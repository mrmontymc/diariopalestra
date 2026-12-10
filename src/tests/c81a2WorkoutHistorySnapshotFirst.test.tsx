// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { ThemeProvider } from '../context/ThemeContext';
import { WorkoutProvider } from '../context/WorkoutContext';
import { HeartRateProvider } from '../context/HeartRateContext';
import { WorkoutHistoryView } from '../components/WorkoutHistoryView';
import { WeightTrackingView } from '../components/WeightTrackingView';
import { INITIAL_EXERCISE_VARIANTS } from '../data/defaultVariants';
import { STORAGE_KEYS } from '../utils/storagePersistence';
import { buildExerciseSemanticSnapshot } from '../utils/semanticSnapshot';
import { rebuildVariantWeightsFromHistory } from '../utils/weightStats';
import type {
  CardioUserProfile,
  ExerciseLogItem,
  ExerciseSemanticSnapshot,
  ExerciseVariant,
  ExerciseVariantStats,
  WorkoutSessionLog
} from '../types/workout';

const BASE_TIME = new Date('2026-11-28T12:00:00.000Z').getTime();

const BASE_PROFILE: CardioUserProfile = {
  gender: 'uomo',
  weightKg: 75,
  heightCm: 175,
  age: 30
};

function renderHistoryView() {
  return render(
    <ThemeProvider>
      <WorkoutProvider>
        <HeartRateProvider>
          <WorkoutHistoryView />
        </HeartRateProvider>
      </WorkoutProvider>
    </ThemeProvider>
  );
}

function renderWeightTrackingView() {
  return render(
    <ThemeProvider>
      <WorkoutProvider>
        <HeartRateProvider>
          <WeightTrackingView />
        </HeartRateProvider>
      </WorkoutProvider>
    </ThemeProvider>
  );
}

function selectCategoryFilter(label: string) {
  if (!screen.queryByText('Filtra per categoria')) {
    const triggerBtn = screen
      .getAllByRole('button')
      .find(btn => Boolean(btn.querySelector('svg.lucide-sliders-horizontal')));
    if (!triggerBtn) {
      throw new Error('Trigger filtro categoria non trovato');
    }
    fireEvent.click(triggerBtn);
  }
  const drawer = screen.getByText('Filtra per categoria').closest('div')!.parentElement!;
  fireEvent.click(within(drawer).getByRole('button', { name: label }));
}

function makeSession(overrides: Partial<WorkoutSessionLog> = {}): WorkoutSessionLog {
  return {
    id: 'sess_1',
    routineId: 'routine_test',
    routineTitle: 'Seduta Test',
    date: '2026-11-27T10:00:00.000Z',
    startTime: BASE_TIME - 86_400_000,
    durationSec: 1800,
    completed: true,
    totalActualRestSec: 120,
    averageRestSec: 60,
    restPeriods: [],
    exerciseLogs: [],
    ...overrides
  };
}

function withCanonicalS1(
  item: ExerciseLogItem,
  variants: ExerciseVariant[] = INITIAL_EXERCISE_VARIANTS,
  userProfile: CardioUserProfile = BASE_PROFILE
): ExerciseLogItem {
  return {
    ...item,
    semanticSnapshot: buildExerciseSemanticSnapshot({
      item,
      variants,
      userProfile
    })
  };
}

describe('C.8.1-A2.3b — WorkoutHistoryView Snapshot-First + A23A-03', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(BASE_TIME);
    window.localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('1. S1 valido: presenta correttamente ponderabile bilaterale (kg), per-lato (kg/lato) e non ponderabili (s/m/cal/rip) in Diario e Statistiche', () => {
    const session = makeSession({
      id: 'sess_s1_types',
      routineTitle: 'Seduta S1 Completa',
      exerciseLogs: [
        withCanonicalS1({
          variantId: 'back_squat',
          variantName: 'Back Squat',
          isFondamentale: true,
          sets: [{ setNumber: 1, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: true }]
        }),
        withCanonicalS1({
          variantId: 'panca_manubri',
          variantName: 'Panca Manubri',
          isFondamentale: true,
          sets: [{ setNumber: 1, targetWeight: 20, actualWeight: 20, targetReps: 10, actualReps: 10, completed: true }]
        }),
        withCanonicalS1({
          variantId: 'plank_isometrico',
          variantName: 'Plank Isometrico',
          isFondamentale: false,
          sets: [{ setNumber: 1, targetWeight: 0, actualWeight: 0, targetReps: 60, actualReps: 60, completed: true }]
        }),
        withCanonicalS1({
          variantId: 'vogatore_metcon',
          variantName: 'Vogatore (Concept2)',
          isFondamentale: false,
          sets: [{ setNumber: 1, targetWeight: 500, actualWeight: 500, targetReps: 1, actualReps: 1, completed: true }]
        }),
        withCanonicalS1({
          variantId: 'air_bike',
          variantName: 'Air Bike',
          isFondamentale: false,
          sets: [{ setNumber: 1, targetWeight: 25, actualWeight: 25, targetReps: 1, actualReps: 1, completed: true }]
        }),
        withCanonicalS1({
          variantId: 'wall_ball',
          variantName: 'Wall Ball',
          isFondamentale: false,
          sets: [{ setNumber: 1, targetWeight: 9, actualWeight: 9, targetReps: 15, actualReps: 15, completed: true }]
        })
      ]
    });

    window.localStorage.setItem(STORAGE_KEYS.SESSION_LOGS, JSON.stringify([session]));
    renderHistoryView();

    const card = screen.getByText('Seduta S1 Completa').closest('article')!;
    expect(within(card).getByText('500 kg')).toBeInTheDocument();
    expect(within(card).getByText('200 kg/lato')).toBeInTheDocument();

    fireEvent.click(within(card).getByRole('button', { name: /Mostra dettagli/i }));
    expect(within(card).getByText('100kg×5')).toBeInTheDocument();
    expect(within(card).getByText('20 kg/lato×10')).toBeInTheDocument();
    expect(within(card).getByText('60s')).toBeInTheDocument();
    expect(within(card).getByText('500 m')).toBeInTheDocument();
    expect(within(card).getByText('25 cal')).toBeInTheDocument();
    expect(within(card).getByText('9 · 15 rip')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Statistiche' }));
    const volumeCard = screen.getByText('Volume sollevato').closest('div')!.parentElement!;
    expect(within(volumeCard).getByText('500 kg')).toBeInTheDocument();
    expect(within(volumeCard).getByText('500 kg · 6 serie')).toBeInTheDocument();
    expect(within(volumeCard).getByText('200 kg/lato (separato)')).toBeInTheDocument();

    expect(screen.getByText('Classifica Volume (kg)')).toBeInTheDocument();
    expect(screen.getByText('Classifica Volume per lato (kg/lato)')).toBeInTheDocument();
    expect(screen.getByText('Altre Metriche Verificate (S1)')).toBeInTheDocument();
    expect(screen.getByText('500 kg vol')).toBeInTheDocument();
    expect(screen.getByText('200 kg/lato vol')).toBeInTheDocument();
    expect(screen.getByText('60 s tot')).toBeInTheDocument();
    expect(screen.getByText('500 m tot')).toBeInTheDocument();
    expect(screen.getByText('25 cal tot')).toBeInTheDocument();
    expect(screen.getByText('15 rip tot')).toBeInTheDocument();
  });

  it('2. S2 senza snapshot: distingue recupero per (variantId + sessionId) vs assenza totale, mai match per nome e nessuna unità dal catalogo', () => {
    const s2Warm = makeSession({
      id: 'sess_s2_warm',
      routineTitle: 'Legacy Warm',
      date: '2026-11-27T10:00:00.000Z',
      exerciseLogs: [
        {
          variantId: 'panca_manubri',
          variantName: 'Panca Manubri',
          isFondamentale: true,
          sets: [{ setNumber: 1, targetWeight: 24, actualWeight: 24, targetReps: 10, actualReps: 10, completed: true }]
        }
      ]
    });

    const s2ColdDifferentIdSameName = makeSession({
      id: 'sess_s2_cold',
      routineTitle: 'Legacy Cold',
      date: '2026-11-26T10:00:00.000Z',
      startTime: BASE_TIME - 2 * 86_400_000,
      exerciseLogs: [
        {
          variantId: 'other_variant_id',
          variantName: 'Panca Manubri',
          isFondamentale: true,
          sets: [{ setNumber: 1, targetWeight: 18, actualWeight: 18, targetReps: 8, actualReps: 8, completed: true }]
        }
      ]
    });

    const stats: Record<string, ExerciseVariantStats> = {
      panca_manubri: {
        variantId: 'panca_manubri',
        variantName: 'Panca Manubri',
        maxWeightKg: 24,
        lastUsedWeightKg: 24,
        lastUsedReps: 10,
        lastTrainedDate: '2026-11-27T10:00:00.000Z',
        progressionStreak: 0,
        history: [
          {
            date: '2026-11-27T10:00:00.000Z',
            sets: [{ weight: 24, reps: 10, completed: true }],
            maxWeight: 24,
            volumeKg: 240,
            source: 'session',
            sessionId: 'sess_s2_warm'
          },
          {
            // stesso variantId ma sessionId diverso -> non deve contaminare s2ColdDifferentIdSameName
            date: '2026-11-25T10:00:00.000Z',
            sets: [{ weight: 30, reps: 10, completed: true }],
            maxWeight: 30,
            volumeKg: 300,
            source: 'session',
            sessionId: 'sess_other'
          }
        ]
      }
    };

    window.localStorage.setItem(STORAGE_KEYS.SESSION_LOGS, JSON.stringify([s2Warm, s2ColdDifferentIdSameName]));
    window.localStorage.setItem(STORAGE_KEYS.VARIANT_WEIGHTS, JSON.stringify(stats));
    renderHistoryView();

    const warmCard = screen.getByText('Legacy Warm').closest('article')!;
    expect(within(warmCard).getByText('~240')).toBeInTheDocument();
    expect(within(warmCard).getByText('Unità sconosciuta')).toBeInTheDocument();
    fireEvent.click(within(warmCard).getByRole('button', { name: /Mostra dettagli/i }));
    expect(within(warmCard).getByText('24 × 10')).toBeInTheDocument();
    expect(within(warmCard).queryByText(/24 kg/)).not.toBeInTheDocument();
    expect(within(warmCard).getByText('Volume storico non verificato — unità sconosciuta: ~240')).toBeInTheDocument();

    const coldCard = screen.getByText('Legacy Cold').closest('article')!;
    expect(within(coldCard).getByText('—')).toBeInTheDocument();
    expect(within(coldCard).getByText('Non verificabile')).toBeInTheDocument();
    fireEvent.click(within(coldCard).getByRole('button', { name: /Mostra dettagli/i }));
    expect(within(coldCard).getByText('18 × 8')).toBeInTheDocument();
    expect(within(coldCard).queryByText(/18 kg/)).not.toBeInTheDocument();
    expect(within(coldCard).getByText('Valori grezzi storici senza unità verificabile')).toBeInTheDocument();
  });

  it('3 & 4. S3 (snapshot corrotto o null) e S1 unresolved: nessun fallback, etichette dedicate, dati grezzi senza unità', () => {
    // S3 intenzionale: snapshot corrotto / null per verificare assenza di fallback
    const corruptSnap = {
      formulaVersion: 1,
      variantResolved: true,
      resolvedVariantId: 'back_squat',
      volumeSemantics: 'ponderable',
      metricKind: 'cardio',
      defaultUnit: 'kg',
      is1RmEligible: true,
      isProgressionEligible: true,
      isWeightedVolumeEligible: true,
      isDynamicBodyweightStrength: false,
      recordedVolumeKg: 600
    } as unknown as ExerciseSemanticSnapshot;

    const s3CorruptSess = makeSession({
      id: 'sess_s3_corrupt',
      routineTitle: 'Seduta S3 Corrotta',
      exerciseLogs: [
        {
          variantId: 'back_squat',
          variantName: 'Back Squat',
          isFondamentale: true,
          sets: [{ setNumber: 1, targetWeight: 120, actualWeight: 120, targetReps: 5, actualReps: 5, completed: true }],
          semanticSnapshot: corruptSnap
        }
      ]
    });

    const s3NullSess = makeSession({
      id: 'sess_s3_null',
      routineTitle: 'Seduta S3 Null',
      date: '2026-11-26T10:00:00.000Z',
      startTime: BASE_TIME - 2 * 86_400_000,
      exerciseLogs: [
        {
          variantId: 'back_squat',
          variantName: 'Back Squat',
          isFondamentale: true,
          sets: [{ setNumber: 1, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: true }],
          semanticSnapshot: null as unknown as ExerciseSemanticSnapshot
        }
      ]
    });

    const unresolvedSess = makeSession({
      id: 'sess_unresolved',
      routineTitle: 'Seduta Unresolved',
      date: '2026-11-25T10:00:00.000Z',
      startTime: BASE_TIME - 3 * 86_400_000,
      exerciseLogs: [
        withCanonicalS1(
          {
            variantId: 'custom_unknown',
            variantName: 'Esercizio Rimosso',
            isFondamentale: false,
            sets: [{ setNumber: 1, targetWeight: 45, actualWeight: 45, targetReps: 8, actualReps: 8, completed: true }]
          },
          INITIAL_EXERCISE_VARIANTS
        )
      ]
    });

    window.localStorage.setItem(
      STORAGE_KEYS.SESSION_LOGS,
      JSON.stringify([s3CorruptSess, s3NullSess, unresolvedSess])
    );
    renderHistoryView();

    const c1 = screen.getByText('Seduta S3 Corrotta').closest('article')!;
    expect(within(c1).getByText('—')).toBeInTheDocument();
    expect(within(c1).getByText('Snapshot non valido')).toBeInTheDocument();
    fireEvent.click(within(c1).getByRole('button', { name: /Mostra dettagli/i }));
    expect(within(c1).getByText('120 × 5')).toBeInTheDocument();
    expect(within(c1).queryByText('120kg×5')).not.toBeInTheDocument();
    expect(within(c1).getByText('Snapshot non valido · valori grezzi senza unità')).toBeInTheDocument();

    const c2 = screen.getByText('Seduta S3 Null').closest('article')!;
    expect(within(c2).getByText('Snapshot non valido')).toBeInTheDocument();
    fireEvent.click(within(c2).getByRole('button', { name: /Mostra dettagli/i }));
    expect(within(c2).getByText('100 × 5')).toBeInTheDocument();
    expect(within(c2).queryByText('100kg×5')).not.toBeInTheDocument();

    const c3 = screen.getByText('Seduta Unresolved').closest('article')!;
    expect(within(c3).getByText('Non risolto')).toBeInTheDocument();
    fireEvent.click(within(c3).getByRole('button', { name: /Mostra dettagli/i }));
    expect(within(c3).getByText('45 × 8')).toBeInTheDocument();
    expect(within(c3).queryByText(/rip/)).not.toBeInTheDocument();
    expect(within(c3).queryByText(/kg/)).not.toBeInTheDocument();
    expect(within(c3).getByText('Variante non risolta · nessuna unità dedotta')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Statistiche' }));
    const volumeCard = screen.getByText('Volume sollevato').closest('div')!.parentElement!;
    expect(within(volumeCard).getByText('0 kg')).toBeInTheDocument();
    expect(within(volumeCard).getByText('0 kg · 3 serie')).toBeInTheDocument();
    expect(screen.getByText('Storico Non Verificato (S2 / S3 / Non risolti)')).toBeInTheDocument();
    expect(screen.queryByText('Classifica Volume (kg)')).not.toBeInTheDocument();
  });

  it('5. Mutazione catalogo variants post-registrazione: S1 resta invariante e S2 non adotta il catalogo mutato', () => {
    const originalSquat = withCanonicalS1({
      variantId: 'back_squat',
      variantName: 'Back Squat',
      isFondamentale: true,
      sets: [{ setNumber: 1, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: true }]
    });

    const s1Session = makeSession({
      id: 'sess_s1_before_mutation',
      routineTitle: 'Squat S1 Pre-Mutazione',
      date: '2026-11-27T10:00:00.000Z',
      exerciseLogs: [originalSquat]
    });

    const s2Session = makeSession({
      id: 'sess_s2_before_mutation',
      routineTitle: 'Squat S2 Legacy',
      date: '2026-11-26T10:00:00.000Z',
      startTime: BASE_TIME - 2 * 86_400_000,
      exerciseLogs: [
        {
          variantId: 'back_squat',
          variantName: 'Back Squat',
          isFondamentale: true,
          sets: [{ setNumber: 1, targetWeight: 90, actualWeight: 90, targetReps: 5, actualReps: 5, completed: true }]
        }
      ]
    });

    const mutatedVariants = INITIAL_EXERCISE_VARIANTS.map(v =>
      v.id === 'back_squat'
        ? { ...v, category: 'cardio' as const, defaultUnit: 'calorie' as const, equipment: 'vogatore' as const }
        : v
    );

    window.localStorage.setItem(STORAGE_KEYS.VARIANTS, JSON.stringify(mutatedVariants));
    window.localStorage.setItem(STORAGE_KEYS.SESSION_LOGS, JSON.stringify([s1Session, s2Session]));
    renderHistoryView();

    // Filtro Fondamentali: S1 resta visibile (snapshot dice fondamentale), S2 escluso (nessun snapshot)
    selectCategoryFilter('Fondamentali');
    expect(screen.getByRole('button', { name: 'Diario (1)' })).toBeInTheDocument();
    expect(screen.getByText('Squat S1 Pre-Mutazione')).toBeInTheDocument();
    expect(screen.queryByText('Squat S2 Legacy')).not.toBeInTheDocument();

    // Filtro Cardio: né S1 né S2 vengono riclassificati nel catalogo mutato
    selectCategoryFilter('Cardio');
    expect(screen.getByRole('button', { name: 'Diario (0)' })).toBeInTheDocument();

    // Torna a Tutti: S1 mostra kg, S2 mostra valori grezzi senza 'cal' né 'kg'
    selectCategoryFilter('Tutti');
    const s1Card = screen.getByText('Squat S1 Pre-Mutazione').closest('article')!;
    expect(within(s1Card).getByText('500 kg')).toBeInTheDocument();
    fireEvent.click(within(s1Card).getByRole('button', { name: /Mostra dettagli/i }));
    expect(within(s1Card).getByText('100kg×5')).toBeInTheDocument();
    expect(within(s1Card).queryByText(/100 cal/)).not.toBeInTheDocument();

    const s2Card = screen.getByText('Squat S2 Legacy').closest('article')!;
    fireEvent.click(within(s2Card).getByRole('button', { name: /Mostra dettagli/i }));
    expect(within(s2Card).getByText('90 × 5')).toBeInTheDocument();
    expect(within(s2Card).queryByText(/\b90 cal\b|\bcal\b/i)).not.toBeInTheDocument();
  });

  it('6 & 7. Mutazione profilo corporeo + Corpo libero S1: usa recordedVolumeKg e dati biometrici dello snapshot in Diario e Statistiche', () => {
    const pullupBlock = withCanonicalS1(
      {
        variantId: 'trazioni_sbarra',
        variantName: 'Trazioni alla sbarra',
        isFondamentale: true,
        sets: [{ setNumber: 1, targetWeight: 10, actualWeight: 10, targetReps: 8, actualReps: 8, completed: true }]
      },
      INITIAL_EXERCISE_VARIANTS,
      BASE_PROFILE
    );
    if (
      !pullupBlock.semanticSnapshot ||
      !pullupBlock.semanticSnapshot.variantResolved ||
      pullupBlock.semanticSnapshot.recordedVolumeKg === null
    ) {
      throw new Error('Expected resolved pullup snapshot with numeric recordedVolumeKg');
    }
    const snapVol = pullupBlock.semanticSnapshot.recordedVolumeKg;
    expect(snapVol).toBeGreaterThan(0);

    const bwSession = makeSession({
      id: 'sess_bw_s1',
      routineTitle: 'Trazioni S1',
      exerciseLogs: [pullupBlock]
    });

    const changedProfile: CardioUserProfile = {
      gender: 'uomo',
      weightKg: 110,
      heightCm: 195,
      age: 35
    };

    window.localStorage.setItem(STORAGE_KEYS.USER_BIOMETRICS, JSON.stringify(changedProfile));
    window.localStorage.setItem(STORAGE_KEYS.SESSION_LOGS, JSON.stringify([bwSession]));
    renderHistoryView();

    const card = screen.getByText('Trazioni S1').closest('article')!;
    expect(within(card).getByText(`${snapVol.toLocaleString()} kg`)).toBeInTheDocument();

    fireEvent.click(within(card).getByRole('button', { name: /Mostra dettagli/i }));
    expect(within(card).getByText('+10 kg zavorra × 8 rip')).toBeInTheDocument();
    expect(
      within(card).getByText(`Volume storico: ${snapVol.toLocaleString()} kg · Storico su profilo 75 kg · 175 cm`)
    ).toBeInTheDocument();
    expect(within(card).queryByText(/110 kg/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Statistiche' }));
    const volumeCard = screen.getByText('Volume sollevato').closest('div')!.parentElement!;
    expect(within(volumeCard).getByText(`${snapVol.toLocaleString()} kg · 1 serie`)).toBeInTheDocument();
    expect(screen.getByText(/Profilo 75 kg · 175 cm/)).toBeInTheDocument();
    expect(screen.queryByText(/Profilo 110 kg/)).not.toBeInTheDocument();
  });

  it('8, 9 & 10. Blocchi misti nella stessa seduta, separazione rigorosa kg / kg_lato / sconosciuta anche con stesso variantName, e S2/S3 mai nei totali verificati', () => {
    const s2Stats: Record<string, ExerciseVariantStats> = {
      legacy_press: {
        variantId: 'legacy_press',
        variantName: 'Press Legacy',
        maxWeightKg: 60,
        lastUsedWeightKg: 60,
        lastUsedReps: 6,
        lastTrainedDate: '2026-11-27T10:00:00.000Z',
        progressionStreak: 0,
        history: [
          {
            date: '2026-11-27T10:00:00.000Z',
            sets: [{ weight: 60, reps: 6, completed: true }],
            maxWeight: 60,
            volumeKg: 360,
            source: 'session',
            sessionId: 'sess_mixed_multi'
          }
        ]
      }
    };

    const sameNameCustomVariants: ExerciseVariant[] = [
      {
        id: 'var_bilateral_same_name',
        name: 'Panca Stesso Nome',
        parentPattern: 'bench',
        category: 'fondamentale',
        muscleGroup: 'petto',
        equipment: 'bilanciere',
        defaultUnit: 'kg',
        progressionRule: 'Standard',
        isDefaultInPdf: false
      },
      {
        id: 'var_per_side_same_name',
        name: 'Panca Stesso Nome',
        parentPattern: 'bench',
        category: 'fondamentale',
        muscleGroup: 'petto',
        equipment: 'manubri',
        defaultUnit: 'kg_lato',
        progressionRule: 'Standard',
        isDefaultInPdf: false
      }
    ];

    const mixedSession = makeSession({
      id: 'sess_mixed_multi',
      routineTitle: 'Seduta Multi Semantica',
      exerciseLogs: [
        withCanonicalS1(
          {
            variantId: 'var_bilateral_same_name',
            variantName: 'Panca Stesso Nome',
            isFondamentale: true,
            sets: [{ setNumber: 1, targetWeight: 80, actualWeight: 80, targetReps: 5, actualReps: 5, completed: true }]
          },
          sameNameCustomVariants
        ),
        withCanonicalS1(
          {
            variantId: 'var_per_side_same_name',
            variantName: 'Panca Stesso Nome',
            isFondamentale: true,
            sets: [{ setNumber: 1, targetWeight: 20, actualWeight: 20, targetReps: 8, actualReps: 8, completed: true }]
          },
          sameNameCustomVariants
        ),
        withCanonicalS1({
          variantId: 'plank_isometrico',
          variantName: 'Plank Isometrico',
          isFondamentale: false,
          sets: [{ setNumber: 1, targetWeight: 0, actualWeight: 0, targetReps: 45, actualReps: 45, completed: true }]
        }),
        {
          variantId: 'legacy_press',
          variantName: 'Press Legacy',
          isFondamentale: true,
          sets: [{ setNumber: 1, targetWeight: 60, actualWeight: 60, targetReps: 6, actualReps: 6, completed: true }]
        },
        {
          variantId: 'back_squat',
          variantName: 'Squat Corrotto',
          isFondamentale: true,
          sets: [{ setNumber: 1, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: true }],
          semanticSnapshot: { formulaVersion: 99 } as unknown as ExerciseSemanticSnapshot
        }
      ]
    });

    window.localStorage.setItem(STORAGE_KEYS.VARIANT_WEIGHTS, JSON.stringify(s2Stats));
    window.localStorage.setItem(STORAGE_KEYS.SESSION_LOGS, JSON.stringify([mixedSession]));
    renderHistoryView();

    const card = screen.getByText('Seduta Multi Semantica').closest('article')!;
    expect(within(card).getByText('400 kg')).toBeInTheDocument();
    expect(within(card).getByText('160 kg/lato')).toBeInTheDocument();
    expect(within(card).getByText('~360 non verif.')).toBeInTheDocument();
    expect(within(card).queryByText('560 kg')).not.toBeInTheDocument();
    expect(within(card).queryByText('720 kg')).not.toBeInTheDocument();
    expect(within(card).queryByText('920 kg')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Statistiche' }));
    const volumeCard = screen.getByText('Volume sollevato').closest('div')!.parentElement!;
    expect(within(volumeCard).getByText('400 kg')).toBeInTheDocument();
    expect(within(volumeCard).getByText('400 kg · 5 serie')).toBeInTheDocument();
    expect(within(volumeCard).getByText('160 kg/lato (separato)')).toBeInTheDocument();
    expect(within(volumeCard).getByText('Storico non verificato (unità sconosciuta): ~360')).toBeInTheDocument();

    // Sezioni separate anche con variantName identico ('Panca Stesso Nome')
    expect(screen.getAllByText('Panca Stesso Nome')).toHaveLength(2);
    expect(screen.getByText('400 kg vol')).toBeInTheDocument();
    expect(screen.getByText('160 kg/lato vol')).toBeInTheDocument();
    expect(screen.getByText('~360 non verif.')).toBeInTheDocument();
  });

  it('11 & 12. Filtri semantici escludono S2/S3/S1 unresolved per categorie specifiche, ma "Tutti" li conserva integralmente', () => {
    const s1Squat = makeSession({
      id: 'sess_filter_s1',
      routineTitle: 'Squat S1 Verificato',
      exerciseLogs: [
        withCanonicalS1({
          variantId: 'back_squat',
          variantName: 'Back Squat',
          isFondamentale: true,
          sets: [{ setNumber: 1, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: true }]
        })
      ]
    });

    const s2Squat = makeSession({
      id: 'sess_filter_s2',
      routineTitle: 'Squat S2 Legacy',
      date: '2026-11-26T10:00:00.000Z',
      startTime: BASE_TIME - 2 * 86_400_000,
      exerciseLogs: [
        {
          variantId: 'back_squat',
          variantName: 'Back Squat',
          isFondamentale: true,
          sets: [{ setNumber: 1, targetWeight: 95, actualWeight: 95, targetReps: 5, actualReps: 5, completed: true }]
        }
      ]
    });

    const s3Pullup = makeSession({
      id: 'sess_filter_s3',
      routineTitle: 'Trazioni S3 Corrotte',
      date: '2026-11-25T10:00:00.000Z',
      startTime: BASE_TIME - 3 * 86_400_000,
      exerciseLogs: [
        {
          variantId: 'trazioni_sbarra',
          variantName: 'Trazioni alla sbarra',
          isFondamentale: true,
          sets: [{ setNumber: 1, targetWeight: 0, actualWeight: 0, targetReps: 10, actualReps: 10, completed: true }],
          semanticSnapshot: null as unknown as ExerciseSemanticSnapshot
        }
      ]
    });

    const unresolvedPlank = makeSession({
      id: 'sess_filter_unresolved',
      routineTitle: 'Plank Non Risolto',
      date: '2026-11-24T10:00:00.000Z',
      startTime: BASE_TIME - 4 * 86_400_000,
      exerciseLogs: [
        withCanonicalS1(
          {
            variantId: 'custom_plank',
            variantName: 'Plank Isometrico',
            isFondamentale: false,
            sets: [{ setNumber: 1, targetWeight: 0, actualWeight: 0, targetReps: 60, actualReps: 60, completed: true }]
          },
          []
        )
      ]
    });

    window.localStorage.setItem(
      STORAGE_KEYS.SESSION_LOGS,
      JSON.stringify([s1Squat, s2Squat, s3Pullup, unresolvedPlank])
    );
    renderHistoryView();

    // Filtro Tutti conserva tutte le 4 sedute
    expect(screen.getByRole('button', { name: 'Diario (4)' })).toBeInTheDocument();

    // Filtro Fondamentali: solo S1 Squat (esclude S2 Squat nonostante isFondamentale: true)
    selectCategoryFilter('Fondamentali');
    expect(screen.getByRole('button', { name: 'Diario (1)' })).toBeInTheDocument();
    expect(screen.getByText('Squat S1 Verificato')).toBeInTheDocument();
    expect(screen.queryByText('Squat S2 Legacy')).not.toBeInTheDocument();

    // Filtro Corpo libero: S3 Trazioni escluso nonostante nome 'Trazioni alla sbarra'
    selectCategoryFilter('Corpo libero');
    expect(screen.getByRole('button', { name: 'Diario (0)' })).toBeInTheDocument();

    // Filtro Core: Plank unresolved escluso nonostante nome 'Plank Isometrico'
    selectCategoryFilter('Core');
    expect(screen.getByRole('button', { name: 'Diario (0)' })).toBeInTheDocument();

    // Ripristina Tutti -> tutte e 4 conservate
    selectCategoryFilter('Tutti');
    expect(screen.getByRole('button', { name: 'Diario (4)' })).toBeInTheDocument();
    expect(screen.getByText('Squat S2 Legacy')).toBeInTheDocument();
    expect(screen.getByText('Trazioni S3 Corrotte')).toBeInTheDocument();
    expect(screen.getByText('Plank Non Risolto')).toBeInTheDocument();
  });

  it('A23A-03: WeightTrackingView non mostra più la nota globale derivata dal catalogo su card bodyweight S2/S3', () => {
    const s2PullupSession = makeSession({
      id: 'sess_wt_s2_bw',
      exerciseLogs: [
        {
          variantId: 'trazioni_sbarra',
          variantName: 'Trazioni alla sbarra',
          isFondamentale: true,
          sets: [{ setNumber: 1, targetWeight: 0, actualWeight: 0, targetReps: 10, actualReps: 10, completed: true }]
        }
      ]
    });

    const statsMap = rebuildVariantWeightsFromHistory({
      sessionLogs: [s2PullupSession],
      existingVariantWeights: {},
      variants: INITIAL_EXERCISE_VARIANTS,
      userProfile: BASE_PROFILE,
      prsResetAt: null
    });

    window.localStorage.setItem(STORAGE_KEYS.SESSION_LOGS, JSON.stringify([s2PullupSession]));
    window.localStorage.setItem(STORAGE_KEYS.VARIANT_WEIGHTS, JSON.stringify(statsMap));

    renderWeightTrackingView();
    const pullupCard = screen.getByRole('article', { name: 'Trazioni alla sbarra' });
    fireEvent.click(within(pullupCard).getByRole('button', { name: /Dettagli & storico/i }));

    expect(
      screen.queryByText(/I valori nello storico riportano il carico esterno registrato, separato dal carico totale stimato/i)
    ).not.toBeInTheDocument();
    expect(within(pullupCard).getByText('0 × 10')).toBeInTheDocument();
  });

  it('A23B-01: gruppi misti con stesso variantId (S1+S2, S1+S3, S2+S2) non perdono né duplicano il volume S1 verificato', () => {
    const sessS1PlusS2 = makeSession({
      id: 'sess_a23b01_s1_s2',
      routineTitle: 'Stesso Variant S1 + S2',
      date: '2026-11-27T10:00:00.000Z',
      exerciseLogs: [
        withCanonicalS1({
          variantId: 'back_squat',
          variantName: 'Back Squat',
          isFondamentale: true,
          sets: [{ setNumber: 1, targetWeight: 100, actualWeight: 100, targetReps: 3, actualReps: 3, completed: true }]
        }),
        {
          variantId: 'back_squat',
          variantName: 'Back Squat',
          isFondamentale: true,
          sets: [{ setNumber: 1, targetWeight: 60, actualWeight: 60, targetReps: 2, actualReps: 2, completed: true }]
        }
      ]
    });

    const sessS1PlusS3 = makeSession({
      id: 'sess_a23b01_s1_s3',
      routineTitle: 'Stesso Variant S1 + S3',
      date: '2026-11-26T10:00:00.000Z',
      startTime: BASE_TIME - 2 * 86_400_000,
      exerciseLogs: [
        withCanonicalS1({
          variantId: 'panca_piana',
          variantName: 'Panca Piana con Bilanciere',
          isFondamentale: true,
          sets: [{ setNumber: 1, targetWeight: 80, actualWeight: 80, targetReps: 5, actualReps: 5, completed: true }]
        }),
        {
          variantId: 'panca_piana',
          variantName: 'Panca Piana con Bilanciere',
          isFondamentale: true,
          sets: [{ setNumber: 1, targetWeight: 50, actualWeight: 50, targetReps: 5, actualReps: 5, completed: true }],
          semanticSnapshot: null as unknown as ExerciseSemanticSnapshot
        }
      ]
    });

    const sessDoubleS2 = makeSession({
      id: 'sess_a23b01_s2_s2',
      routineTitle: 'Stesso Variant S2 + S2',
      date: '2026-11-25T10:00:00.000Z',
      startTime: BASE_TIME - 3 * 86_400_000,
      exerciseLogs: [
        {
          variantId: 'stacco_rumeno',
          variantName: 'Stacco Rumeno',
          isFondamentale: false,
          sets: [{ setNumber: 1, targetWeight: 70, actualWeight: 70, targetReps: 8, actualReps: 8, completed: true }]
        },
        {
          variantId: 'stacco_rumeno',
          variantName: 'Stacco Rumeno',
          isFondamentale: false,
          sets: [{ setNumber: 1, targetWeight: 50, actualWeight: 50, targetReps: 8, actualReps: 8, completed: true }]
        }
      ]
    });

    const stats: Record<string, ExerciseVariantStats> = {
      back_squat: {
        variantId: 'back_squat',
        variantName: 'Back Squat',
        maxWeightKg: 100,
        lastUsedWeightKg: 100,
        lastUsedReps: 3,
        lastTrainedDate: '2026-11-27T10:00:00.000Z',
        progressionStreak: 0,
        history: [
          {
            date: '2026-11-27T10:00:00.000Z',
            sets: [{ weight: 60, reps: 2, completed: true }],
            maxWeight: 60,
            volumeKg: 120,
            source: 'session',
            sessionId: 'sess_a23b01_s1_s2'
          }
        ]
      },
      stacco_rumeno: {
        variantId: 'stacco_rumeno',
        variantName: 'Stacco Rumeno',
        maxWeightKg: 70,
        lastUsedWeightKg: 70,
        lastUsedReps: 8,
        lastTrainedDate: '2026-11-25T10:00:00.000Z',
        progressionStreak: 0,
        history: [
          {
            date: '2026-11-25T10:00:00.000Z',
            sets: [{ weight: 70, reps: 8, completed: true }],
            maxWeight: 70,
            volumeKg: 560,
            source: 'session',
            sessionId: 'sess_a23b01_s2_s2'
          }
        ]
      }
    };

    // Prima verifica isolata sulla seduta S1 + S2 (stesso variantId):
    // rebuildVariantWeightsFromHistory azzera matchedEntry.volumeKg su blocchi misti S1+S2 (weightStats.ts:355),
    // ma WorkoutHistoryView conserva integralmente i 300 kg S1 in KPI, Diario e Classifica senza degradarli né sommarli a 420.
    window.localStorage.setItem(STORAGE_KEYS.VARIANT_WEIGHTS, JSON.stringify(stats));
    window.localStorage.setItem(STORAGE_KEYS.SESSION_LOGS, JSON.stringify([sessS1PlusS2]));
    const firstRender = renderHistoryView();

    const s1S2Card = screen.getByText('Stesso Variant S1 + S2').closest('article')!;
    expect(within(s1S2Card).getByText('300 kg')).toBeInTheDocument();
    expect(within(s1S2Card).queryByText('420 kg')).not.toBeInTheDocument();

    fireEvent.click(within(s1S2Card).getByRole('button', { name: /Mostra dettagli/i }));
    expect(within(s1S2Card).getByText('100kg×3')).toBeInTheDocument();
    expect(within(s1S2Card).getByText('60 × 2')).toBeInTheDocument();
    expect(within(s1S2Card).queryByText('60kg×2')).not.toBeInTheDocument();
    expect(within(s1S2Card).getByText('Valori grezzi storici senza unità verificabile')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Statistiche' }));
    const volCard1 = screen.getByText('Volume sollevato').closest('div')!.parentElement!;
    expect(within(volCard1).getByText('300 kg')).toBeInTheDocument();
    expect(within(volCard1).getByText('300 kg · 2 serie')).toBeInTheDocument();
    expect(within(volCard1).queryByText(/kg\/lato/)).not.toBeInTheDocument();
    expect(screen.queryByText(/420/)).not.toBeInTheDocument();
    expect(screen.getByText('300 kg vol')).toBeInTheDocument();
    expect(screen.getByText('Storico Non Verificato (S2 / S3 / Non risolti)')).toBeInTheDocument();

    firstRender.unmount();

    // Seconda verifica combinata: S1+S2 (300 kg) + S1+S3 (400 kg) + S2+S2 (~560 recuperabile senza doppia somma)
    window.localStorage.setItem(STORAGE_KEYS.VARIANT_WEIGHTS, JSON.stringify(stats));
    window.localStorage.setItem(
      STORAGE_KEYS.SESSION_LOGS,
      JSON.stringify([sessS1PlusS2, sessS1PlusS3, sessDoubleS2])
    );
    renderHistoryView();

    const s1S3Card = screen.getByText('Stesso Variant S1 + S3').closest('article')!;
    expect(within(s1S3Card).getByText('400 kg')).toBeInTheDocument();
    fireEvent.click(within(s1S3Card).getByRole('button', { name: /Mostra dettagli/i }));
    expect(within(s1S3Card).getByText('80kg×5')).toBeInTheDocument();
    expect(within(s1S3Card).getByText('50 × 5')).toBeInTheDocument();
    expect(within(s1S3Card).queryByText('50kg×5')).not.toBeInTheDocument();

    const s2S2Card = screen.getByText('Stesso Variant S2 + S2').closest('article')!;
    expect(within(s2S2Card).getByText('~560')).toBeInTheDocument();
    expect(within(s2S2Card).queryByText('~1,120')).not.toBeInTheDocument();
    expect(within(s2S2Card).queryByText('~1120')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Statistiche' }));
    const volCard2 = screen.getByText('Volume sollevato').closest('div')!.parentElement!;
    expect(within(volCard2).getByText('700 kg')).toBeInTheDocument();
    expect(within(volCard2).getByText('700 kg · 6 serie')).toBeInTheDocument();
    expect(within(volCard2).getByText('Storico non verificato (unità sconosciuta): ~560')).toBeInTheDocument();
    expect(screen.getByText('400 kg vol')).toBeInTheDocument();
    expect(screen.getByText('300 kg vol')).toBeInTheDocument();
    expect(screen.getByText('~560 non verif.')).toBeInTheDocument();
  });

  it('A23B-02: la chiave di aggregazione separa bucket S1 per category, volumeSemantics e isDynamicBodyweightStrength con builder canonici', () => {
    // 1. Stesso variantId, stesso metricKind (weighted_bilateral), stessa defaultUnit (kg), category diversa
    const variantFondamentale: ExerciseVariant = {
      id: 'custom_same_unit_cat',
      name: 'Rematore Bilanciere Custom',
      parentPattern: 'row',
      category: 'fondamentale',
      muscleGroup: 'dorso',
      equipment: 'bilanciere',
      defaultUnit: 'kg',
      progressionRule: 'Standard',
      isDefaultInPdf: false
    };
    const variantAccessorio: ExerciseVariant = {
      ...variantFondamentale,
      category: 'accessorio'
    };

    // 2. Stesso variantId, stessa defaultUnit (ripetizioni), isDynamicBodyweightStrength & volumeSemantics & category diverse
    // (Nel modello canonico isDynamicBodyweightStrength === true è valido solo con metricKind === 'bodyweight_dynamic_strength')
    const variantBwStrength: ExerciseVariant = {
      id: 'custom_same_bw_vs_nonpond',
      name: 'Esercizio Corpo Libero Custom',
      parentPattern: 'pullup',
      category: 'fondamentale',
      muscleGroup: 'dorso',
      equipment: 'sbarra',
      defaultUnit: 'ripetizioni',
      progressionRule: 'Standard',
      isDefaultInPdf: false
    };
    const variantBwNonPond: ExerciseVariant = {
      ...variantBwStrength,
      parentPattern: 'core',
      category: 'core',
      equipment: 'corpo libero'
    };

    const sess = makeSession({
      id: 'sess_a23b02_buckets',
      routineTitle: 'Seduta Bucket Semantici',
      exerciseLogs: [
        withCanonicalS1(
          {
            variantId: 'custom_same_unit_cat',
            variantName: 'Rematore Bilanciere Custom',
            isFondamentale: true,
            sets: [{ setNumber: 1, targetWeight: 60, actualWeight: 60, targetReps: 5, actualReps: 5, completed: true }]
          },
          [variantFondamentale]
        ),
        withCanonicalS1(
          {
            variantId: 'custom_same_unit_cat',
            variantName: 'Rematore Bilanciere Custom',
            isFondamentale: false,
            sets: [{ setNumber: 1, targetWeight: 40, actualWeight: 40, targetReps: 5, actualReps: 5, completed: true }]
          },
          [variantAccessorio]
        ),
        withCanonicalS1(
          {
            variantId: 'custom_same_bw_vs_nonpond',
            variantName: 'Esercizio Corpo Libero Custom',
            isFondamentale: true,
            sets: [{ setNumber: 1, targetWeight: 10, actualWeight: 10, targetReps: 8, actualReps: 8, completed: true }]
          },
          [variantBwStrength]
        ),
        withCanonicalS1(
          {
            variantId: 'custom_same_bw_vs_nonpond',
            variantName: 'Esercizio Corpo Libero Custom',
            isFondamentale: false,
            sets: [{ setNumber: 1, targetWeight: 0, actualWeight: 0, targetReps: 15, actualReps: 15, completed: true }]
          },
          [variantBwNonPond]
        )
      ]
    });

    const bwExpectedSnap = sess.exerciseLogs[2].semanticSnapshot;
    if (
      !bwExpectedSnap ||
      !bwExpectedSnap.variantResolved ||
      bwExpectedSnap.recordedVolumeKg === null
    ) {
      throw new Error('Expected resolved bodyweight snapshot with numeric recordedVolumeKg');
    }
    const bwVol = bwExpectedSnap.recordedVolumeKg;
    expect(bwVol).toBeGreaterThan(0);

    const expectedTotalKg = 300 + 200 + bwVol;

    window.localStorage.setItem(STORAGE_KEYS.SESSION_LOGS, JSON.stringify([sess]));
    renderHistoryView();

    fireEvent.click(screen.getByRole('button', { name: 'Statistiche' }));
    const volCard = screen.getByText('Volume sollevato').closest('div')!.parentElement!;
    expect(within(volCard).getByText(`${expectedTotalKg.toLocaleString()} kg · 4 serie`)).toBeInTheDocument();

    // 2 bucket separati per Rematore Bilanciere Custom (Fondamentale 300 kg vol vs Accessorio 200 kg vol)
    expect(screen.getAllByText('Rematore Bilanciere Custom')).toHaveLength(2);
    expect(screen.getByText('300 kg vol')).toBeInTheDocument();
    expect(screen.getByText('200 kg vol')).toBeInTheDocument();
    expect(screen.getByText(/1 serie · 5 rip · Fondamentale/)).toBeInTheDocument();
    expect(screen.getByText(/1 serie · 5 rip · Accessorio/)).toBeInTheDocument();

    // 2 bucket separati per Esercizio Corpo Libero Custom: BW ponderabile (Classifica Volume kg) vs Non ponderabile Core (Altre Metriche Verificate)
    expect(screen.getAllByText('Esercizio Corpo Libero Custom')).toHaveLength(2);
    expect(screen.getByText(`${bwVol.toLocaleString()} kg vol`)).toBeInTheDocument();
    expect(screen.getByText(/1 serie · 8 rip · Corpo libero/)).toBeInTheDocument();
    expect(screen.getByText(/1 serie · 15 rip · Core/)).toBeInTheDocument();
    expect(screen.getByText('15 rip tot')).toBeInTheDocument();
  });
});
