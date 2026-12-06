// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { ThemeProvider } from '../context/ThemeContext';
import { WorkoutProvider } from '../context/WorkoutContext';
import { HeartRateProvider } from '../context/HeartRateContext';
import { WeightTrackingView } from '../components/WeightTrackingView';
import { INITIAL_EXERCISE_VARIANTS } from '../data/defaultVariants';
import { STORAGE_KEYS } from '../utils/storagePersistence';
import {
  resolveHistoryEntryVolumePresentation,
  summarizeHistoryVolumeSemantics
} from '../utils/volumePresentation';
import {
  buildVariantPresentation,
  formatExpandedHistoryPrimaryValue,
  resolveExpandedHistoryPrimaryMetric
} from '../utils/weightTrackingPresentation';
import { rebuildVariantWeightsFromHistory } from '../utils/weightStats';
import type {
  CardioUserProfile,
  ExerciseSemanticSnapshot,
  ExerciseVariant,
  ExerciseVariantStats,
  VariantWeightHistoryEntry,
  WorkoutSessionLog
} from '../types/workout';

const DEFAULT_PROFILE: CardioUserProfile = {
  gender: 'uomo',
  weightKg: 75,
  heightCm: 175,
  age: 30
};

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

function getCard(variantName: string): HTMLElement {
  return screen.getByRole('article', { name: variantName });
}

function getExpandedHistorySection(card: HTMLElement): HTMLElement {
  const el = card.querySelector('.divide-y');
  if (!el) {
    throw new Error('Expanded history container (.divide-y) not found');
  }
  return el as HTMLElement;
}

function makeSession(overrides: Partial<WorkoutSessionLog> = {}): WorkoutSessionLog {
  return {
    id: 'sess_1',
    routineId: 'r_test',
    routineTitle: 'Test Session',
    dayKey: 'lun',
    date: '2026-11-10T10:00:00.000Z',
    startTime: Date.parse('2026-11-10T10:00:00.000Z'),
    endTime: Date.parse('2026-11-10T10:45:00.000Z'),
    durationSec: 2700,
    completed: true,
    exerciseLogs: [],
    totalActualRestSec: 0,
    averageRestSec: 0,
    restPeriods: [],
    ...overrides
  };
}

describe('C.8.1-A2.3a — Adapter semantico e WeightTrackingView (S1/S2/S3, manuali, non ponderabili, unità)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.parse('2026-11-20T12:00:00.000Z'));
    window.localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('1. S1 valido: volume e unità derivati esclusivamente dallo snapshot anche dopo mutazione del catalogo', () => {
    const mutatedBackSquat: ExerciseVariant = {
      ...INITIAL_EXERCISE_VARIANTS.find(v => v.id === 'back_squat')!,
      defaultUnit: 'secondi',
      category: 'cardio',
      equipment: 'vogatore'
    };
    const mutatedVariants = INITIAL_EXERCISE_VARIANTS.map(v =>
      v.id === 'back_squat' ? mutatedBackSquat : v
    );

    const s1Snapshot: ExerciseSemanticSnapshot = {
      formulaVersion: 1,
      variantResolved: true,
      resolvedVariantId: 'back_squat',
      volumeSemantics: 'ponderable',
      metricKind: 'weighted_bilateral',
      defaultUnit: 'kg',
      category: 'fondamentale',
      equipment: 'bilanciere',
      parentPattern: 'squat',
      is1RmEligible: true,
      isProgressionEligible: true,
      isWeightedVolumeEligible: true,
      isDynamicBodyweightStrength: false,
      recordedVolumeKg: 500
    };

    const session = makeSession({
      id: 'sess_s1_squat',
      exerciseLogs: [
        {
          variantId: 'back_squat',
          variantName: 'Back squat',
          isFondamentale: true,
          sets: [{ setNumber: 1, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: true }],
          semanticSnapshot: s1Snapshot
        }
      ]
    });

    const statsMap = rebuildVariantWeightsFromHistory({
      sessionLogs: [session],
      existingVariantWeights: {},
      variants: mutatedVariants,
      userProfile: DEFAULT_PROFILE,
      prsResetAt: null
    });

    window.localStorage.setItem(STORAGE_KEYS.VARIANTS, JSON.stringify(mutatedVariants));
    window.localStorage.setItem(STORAGE_KEYS.SESSION_LOGS, JSON.stringify([session]));
    window.localStorage.setItem(STORAGE_KEYS.VARIANT_WEIGHTS, JSON.stringify(statsMap));

    renderWeightTrackingView();
    const squatCard = getCard('Back squat');
    fireEvent.click(within(squatCard).getByRole('button', { name: /Dettagli & storico/i }));

    expect(within(squatCard).getByText('100 kg')).toBeInTheDocument();
    expect(within(squatCard).getByText('Vol 500 kg')).toBeInTheDocument();
    expect(within(squatCard).getByLabelText('Volume verificato: 500 kg')).toBeInTheDocument();
    expect(within(squatCard).queryByText(/Non ponderabile/i)).not.toBeInTheDocument();
  });

  it('2. S1 bodyweight: utilizza i dati biometrici dello snapshot, non del profilo corrente modificato', () => {
    const bwSnapshot: ExerciseSemanticSnapshot = {
      formulaVersion: 1,
      variantResolved: true,
      resolvedVariantId: 'trazioni_sbarra',
      volumeSemantics: 'ponderable',
      metricKind: 'bodyweight_dynamic_strength',
      defaultUnit: 'ripetizioni',
      category: 'fondamentale',
      equipment: 'sbarra',
      parentPattern: 'pullup',
      is1RmEligible: true,
      isProgressionEligible: false,
      isWeightedVolumeEligible: true,
      isDynamicBodyweightStrength: true,
      bodyweightKgUsed: 75,
      heightCmUsed: 175,
      recordedVolumeKg: 570
    };

    const session = makeSession({
      id: 'sess_s1_bw',
      exerciseLogs: [
        {
          variantId: 'trazioni_sbarra',
          variantName: 'Trazioni alla sbarra',
          isFondamentale: true,
          sets: [{ setNumber: 1, targetWeight: 0, actualWeight: 0, targetReps: 8, actualReps: 8, completed: true }],
          semanticSnapshot: bwSnapshot
        }
      ]
    });

    const changedProfile: CardioUserProfile = {
      gender: 'uomo',
      weightKg: 98,
      heightCm: 192,
      age: 30
    };

    const statsMap = rebuildVariantWeightsFromHistory({
      sessionLogs: [session],
      existingVariantWeights: {},
      variants: INITIAL_EXERCISE_VARIANTS,
      userProfile: changedProfile,
      prsResetAt: null
    });

    window.localStorage.setItem(STORAGE_KEYS.USER_BIOMETRICS, JSON.stringify(changedProfile));
    window.localStorage.setItem(STORAGE_KEYS.SESSION_LOGS, JSON.stringify([session]));
    window.localStorage.setItem(STORAGE_KEYS.VARIANT_WEIGHTS, JSON.stringify(statsMap));

    renderWeightTrackingView();
    const pullupCard = getCard('Trazioni alla sbarra');
    fireEvent.click(within(pullupCard).getByRole('button', { name: /Dettagli & storico/i }));

    expect(within(pullupCard).getByText('Vol 570 kg')).toBeInTheDocument();
    expect(within(pullupCard).getByText('Storico su profilo 75 kg · 175 cm')).toBeInTheDocument();
    expect(within(pullupCard).queryByText(/Vol 74[0-9] kg/)).not.toBeInTheDocument();
    expect(within(pullupCard).queryByText(/Storico su profilo 98 kg/)).not.toBeInTheDocument();
  });

  it('3 & 4. S2 senza e con volume storico recuperabile: distingue — / Semantica non verificabile da ~ / Volume storico non verificato', () => {
    const s2ColdSession = makeSession({
      id: 'sess_s2_cold',
      date: '2026-11-11T10:00:00.000Z',
      startTime: Date.parse('2026-11-11T10:00:00.000Z'),
      endTime: Date.parse('2026-11-11T10:45:00.000Z'),
      exerciseLogs: [
        {
          variantId: 'back_squat',
          variantName: 'Back squat',
          isFondamentale: true,
          sets: [{ setNumber: 1, targetWeight: 90, actualWeight: 90, targetReps: 5, actualReps: 5, completed: true }]
        }
      ]
    });

    const s2WarmSession = makeSession({
      id: 'sess_s2_warm',
      date: '2026-11-14T10:00:00.000Z',
      startTime: Date.parse('2026-11-14T10:00:00.000Z'),
      endTime: Date.parse('2026-11-14T10:45:00.000Z'),
      exerciseLogs: [
        {
          variantId: 'back_squat',
          variantName: 'Back squat',
          isFondamentale: true,
          sets: [{ setNumber: 1, targetWeight: 130, actualWeight: 130, targetReps: 5, actualReps: 5, completed: true }]
        }
      ]
    });

    const seededStats: Record<string, ExerciseVariantStats> = {
      back_squat: {
        variantId: 'back_squat',
        variantName: 'Back squat',
        maxWeightKg: 130,
        lastUsedWeightKg: 130,
        lastUsedReps: 5,
        lastTrainedDate: '2026-11-14T10:00:00.000Z',
        progressionStreak: 0,
        history: [
          {
            date: '2026-11-14T10:00:00.000Z',
            sets: [{ weight: 130, reps: 5, completed: true }],
            maxWeight: 130,
            volumeKg: 650,
            volumeSemantics: 'unknown',
            source: 'session',
            sessionId: 'sess_s2_warm',
            timestampMs: Date.parse('2026-11-14T10:45:00.000Z')
          },
          {
            date: '2026-11-11T10:00:00.000Z',
            sets: [{ weight: 90, reps: 5, completed: true }],
            maxWeight: 90,
            volumeKg: 0,
            volumeSemantics: 'unknown',
            source: 'session',
            sessionId: 'sess_s2_cold',
            timestampMs: Date.parse('2026-11-11T10:45:00.000Z')
          }
        ]
      }
    };

    window.localStorage.setItem(STORAGE_KEYS.SESSION_LOGS, JSON.stringify([s2WarmSession, s2ColdSession]));
    window.localStorage.setItem(STORAGE_KEYS.VARIANT_WEIGHTS, JSON.stringify(seededStats));

    renderWeightTrackingView();
    const squatCard = getCard('Back squat');
    fireEvent.click(within(squatCard).getByRole('button', { name: /Dettagli & storico/i }));

    const squatHistory = getExpandedHistorySection(squatCard);
    expect(within(squatHistory).getByText('130 × 5')).toBeInTheDocument();
    expect(within(squatHistory).getByText('90 × 5')).toBeInTheDocument();
    expect(within(squatHistory).queryByText('130 kg')).not.toBeInTheDocument();
    expect(within(squatHistory).queryByText('90 kg')).not.toBeInTheDocument();
    expect(within(squatHistory).getByText('Vol ~650')).toBeInTheDocument();
    expect(within(squatHistory).getByText('Volume storico non verificato — unità sconosciuta')).toBeInTheDocument();
    expect(within(squatHistory).getAllByText('Valore storico — unità non verificabile')).toHaveLength(2);
    expect(within(squatHistory).getByText('Vol —')).toBeInTheDocument();
    expect(within(squatHistory).getByText('Semantica non verificabile')).toBeInTheDocument();

    const model = buildVariantPresentation({
      variant: INITIAL_EXERCISE_VARIANTS.find(v => v.id === 'back_squat')!,
      stats: seededStats.back_squat,
      userProfile: DEFAULT_PROFILE,
      prsResetAt: null,
      estimated1RM: 151.7,
      sessionLogs: [s2WarmSession, s2ColdSession]
    });
    const summary = summarizeHistoryVolumeSemantics(model.classifiedHistory.map(c => c.volumePresentation));
    expect(summary.verifiedVolumeKg).toBe(0);
    expect(summary.verifiedVolumeKgPerSide).toBe(0);
    expect(summary.unverifiedHistoricalVolumeUnknownUnit).toBe(650);
    expect(summary.s2WithHistoricalVolumeCount).toBe(1);
    expect(summary.s2MissingCount).toBe(1);
  });

  it('5 & 6. S2: modifica del catalogo e del profilo correnti non alterano classificazione o volume storico', () => {
    const s2Session = makeSession({
      id: 'sess_s2_immutable',
      exerciseLogs: [
        {
          variantId: 'trazioni_sbarra',
          variantName: 'Trazioni alla sbarra',
          isFondamentale: true,
          sets: [{ setNumber: 1, targetWeight: 0, actualWeight: 0, targetReps: 10, actualReps: 10, completed: true }]
        }
      ]
    });

    const entryWarm: VariantWeightHistoryEntry = {
      date: '2026-11-10T10:00:00.000Z',
      sets: [{ weight: 0, reps: 10, completed: true }],
      maxWeight: 0,
      volumeKg: 713,
      volumeSemantics: 'unknown',
      source: 'session',
      sessionId: 'sess_s2_immutable',
      timestampMs: Date.parse('2026-11-10T10:45:00.000Z')
    };

    const mutatedPullup: ExerciseVariant = {
      ...INITIAL_EXERCISE_VARIANTS.find(v => v.id === 'trazioni_sbarra')!,
      defaultUnit: 'secondi',
      category: 'core',
      equipment: 'air_bike'
    };

    const baseline = resolveHistoryEntryVolumePresentation({
      entry: entryWarm,
      variantId: 'trazioni_sbarra',
      sessionLogs: [s2Session]
    });

    const baselinePrimary = resolveExpandedHistoryPrimaryMetric(entryWarm, baseline.primaryMetricContext);
    const afterEntry = buildVariantPresentation({
      variant: mutatedPullup,
      stats: {
        variantId: 'trazioni_sbarra',
        variantName: 'Trazioni alla sbarra',
        maxWeightKg: 0,
        lastUsedWeightKg: 0,
        lastUsedReps: 10,
        lastTrainedDate: '2026-11-10T10:00:00.000Z',
        progressionStreak: 0,
        history: [entryWarm]
      },
      userProfile: { gender: 'uomo', weightKg: 105, heightCm: 195, age: 30 },
      prsResetAt: null,
      estimated1RM: 0,
      sessionLogs: [s2Session]
    }).classifiedHistory[0];

    expect(afterEntry.volumePresentation).toEqual(baseline);
    expect(afterEntry.volumePresentation.kind).toBe('s2_unverified_volume');
    expect(afterEntry.volumePresentation.compactText).toBe('Vol ~713');
    expect(afterEntry.volumePresentation.verifiedVolumeKg).toBeNull();
    expect(afterEntry.volumePresentation.verifiedVolumeKgPerSide).toBeNull();
    expect(afterEntry.volumePresentation.unverifiedHistoricalVolumeUnknownUnit).toBe(713);

    const afterPrimary = resolveExpandedHistoryPrimaryMetric(
      afterEntry.entry,
      afterEntry.volumePresentation.primaryMetricContext
    );
    expect(afterPrimary).toEqual(baselinePrimary);
    expect(afterPrimary.text).toBe('0 × 10');
    expect(afterPrimary.text).not.toMatch(/kg|zavorra|s|cal|m|rip/);
    expect(afterPrimary.statusLabel).toBe('Valore storico — unità non verificabile');
  });

  it('7 & 8. S3 su seduta (snapshot corrotto o null): nessun fallback, mostra Snapshot non valido e preserva dati sorgente', () => {
    const corruptedSession = makeSession({
      id: 'sess_s3_corrupt',
      date: '2026-11-15T10:00:00.000Z',
      startTime: Date.parse('2026-11-15T10:00:00.000Z'),
      endTime: Date.parse('2026-11-15T10:45:00.000Z'),
      exerciseLogs: [
        {
          variantId: 'back_squat',
          variantName: 'Back squat',
          isFondamentale: true,
          sets: [{ setNumber: 1, targetWeight: 120, actualWeight: 120, targetReps: 5, actualReps: 5, completed: true }],
          semanticSnapshot: {
            formulaVersion: 99,
            variantResolved: true,
            volumeSemantics: 'ponderable',
            recordedVolumeKg: 600
          } as unknown as ExerciseSemanticSnapshot
        }
      ]
    });

    const nullSnapSession = makeSession({
      id: 'sess_s3_null',
      date: '2026-11-12T10:00:00.000Z',
      startTime: Date.parse('2026-11-12T10:00:00.000Z'),
      endTime: Date.parse('2026-11-12T10:45:00.000Z'),
      exerciseLogs: [
        {
          variantId: 'back_squat',
          variantName: 'Back squat',
          isFondamentale: true,
          sets: [{ setNumber: 1, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: true }],
          semanticSnapshot: null as unknown as ExerciseSemanticSnapshot
        }
      ]
    });

    const rawSessions = [corruptedSession, nullSnapSession];
    const statsMap = rebuildVariantWeightsFromHistory({
      sessionLogs: rawSessions,
      existingVariantWeights: {},
      variants: INITIAL_EXERCISE_VARIANTS,
      userProfile: DEFAULT_PROFILE,
      prsResetAt: null
    });

    const serializedSessionsBefore = JSON.stringify(rawSessions);
    const serializedWeightsBefore = JSON.stringify(statsMap);

    window.localStorage.setItem(STORAGE_KEYS.SESSION_LOGS, serializedSessionsBefore);
    window.localStorage.setItem(STORAGE_KEYS.VARIANT_WEIGHTS, serializedWeightsBefore);

    renderWeightTrackingView();
    const squatCard = getCard('Back squat');
    fireEvent.click(within(squatCard).getByRole('button', { name: /Dettagli & storico/i }));

    const squatHistory = getExpandedHistorySection(squatCard);
    expect(within(squatHistory).getAllByText('Vol —')).toHaveLength(2);
    expect(within(squatHistory).getAllByText('Snapshot non valido')).toHaveLength(2);
    expect(within(squatHistory).getByText('120 × 5')).toBeInTheDocument();
    expect(within(squatHistory).getByText('100 × 5')).toBeInTheDocument();
    expect(within(squatHistory).queryByText('120 kg')).not.toBeInTheDocument();
    expect(within(squatHistory).queryByText('100 kg')).not.toBeInTheDocument();
    expect(within(squatHistory).queryByText(/600/)).not.toBeInTheDocument();
    expect(within(squatHistory).queryByText(/500/)).not.toBeInTheDocument();

    // Dati sorgente preservati in localStorage senza riparazioni o cancellazioni
    expect(window.localStorage.getItem(STORAGE_KEYS.SESSION_LOGS)).toBe(serializedSessionsBefore);
    expect(window.localStorage.getItem(STORAGE_KEYS.VARIANT_WEIGHTS)).toBe(serializedWeightsBefore);
  });

  it('9, 10 & 11. Record manuali: distingue manualSnapshot valido (kg / kg_lato senza x2), assente (S2) e non valido/null (S3)', () => {
    const validManualPerSide: ExerciseSemanticSnapshot = {
      formulaVersion: 1,
      variantResolved: true,
      resolvedVariantId: 'panca_manubri',
      volumeSemantics: 'ponderable',
      metricKind: 'weighted_per_side',
      defaultUnit: 'kg_lato',
      category: 'fondamentale',
      equipment: 'manubri',
      parentPattern: 'bench',
      is1RmEligible: true,
      isProgressionEligible: true,
      isWeightedVolumeEligible: true,
      isDynamicBodyweightStrength: false,
      recordedVolumeKg: 240
    };

    const invalidManualCorrupt = {
      formulaVersion: 1,
      variantResolved: true,
      volumeSemantics: 'ponderable',
      metricKind: 'cardio', // incompatibile con ponderable
      defaultUnit: 'kg',
      is1RmEligible: true,
      isProgressionEligible: true,
      isWeightedVolumeEligible: true,
      isDynamicBodyweightStrength: false,
      recordedVolumeKg: 999
    } as unknown as ExerciseSemanticSnapshot;

    const seeded: Record<string, ExerciseVariantStats> = {
      panca_manubri: {
        variantId: 'panca_manubri',
        variantName: 'Panca piana con manubri',
        maxWeightKg: 24,
        lastUsedWeightKg: 24,
        lastUsedReps: 10,
        lastTrainedDate: '2026-11-18T10:00:00.000Z',
        progressionStreak: 0,
        history: [
          {
            date: '2026-11-18T10:00:00.000Z',
            sets: [{ weight: 24, reps: 10, completed: true }],
            maxWeight: 24,
            volumeKg: 240,
            volumeSemantics: 'ponderable',
            source: 'manual',
            timestampMs: Date.parse('2026-11-18T10:00:00.000Z'),
            manualSnapshot: validManualPerSide
          },
          {
            date: '2026-11-16T10:00:00.000Z',
            sets: [{ weight: 22, reps: 10, completed: true }],
            maxWeight: 22,
            volumeKg: 220,
            source: 'manual',
            timestampMs: Date.parse('2026-11-16T10:00:00.000Z')
          },
          {
            date: '2026-11-14T10:00:00.000Z',
            sets: [{ weight: 20, reps: 10, completed: true }],
            maxWeight: 20,
            volumeKg: 0,
            source: 'manual',
            timestampMs: Date.parse('2026-11-14T10:00:00.000Z')
          },
          {
            date: '2026-11-12T10:00:00.000Z',
            sets: [{ weight: 18, reps: 10, completed: true }],
            maxWeight: 18,
            volumeKg: 180,
            source: 'manual',
            timestampMs: Date.parse('2026-11-12T10:00:00.000Z'),
            manualSnapshot: invalidManualCorrupt
          },
          {
            date: '2026-11-10T10:00:00.000Z',
            sets: [{ weight: 16, reps: 10, completed: true }],
            maxWeight: 16,
            volumeKg: 160,
            source: 'manual',
            timestampMs: Date.parse('2026-11-10T10:00:00.000Z'),
            manualSnapshot: null as unknown as ExerciseSemanticSnapshot
          }
        ]
      }
    };

    const serializedWeightsBefore = JSON.stringify(seeded);
    window.localStorage.setItem(STORAGE_KEYS.VARIANT_WEIGHTS, serializedWeightsBefore);

    renderWeightTrackingView();
    const dbCard = getCard('Panca piana con manubri');
    fireEvent.click(within(dbCard).getByRole('button', { name: /Dettagli & storico/i }));

    const dbHistory = getExpandedHistorySection(dbCard);
    // S1 valido kg/lato senza moltiplicazione x2
    expect(within(dbHistory).getByText('24 kg/lato')).toBeInTheDocument();
    expect(within(dbHistory).getByText('Vol 240 kg/lato')).toBeInTheDocument();
    expect(within(dbHistory).queryByText(/480/)).not.toBeInTheDocument();
    // S2 con volume recuperabile (nessuna unità dal catalogo per la metrica primaria né per il volume)
    expect(within(dbHistory).getByText('22 × 10')).toBeInTheDocument();
    expect(within(dbHistory).queryByText('22 kg/lato')).not.toBeInTheDocument();
    expect(within(dbHistory).getByText('Vol ~220')).toBeInTheDocument();
    expect(within(dbHistory).getByText('Volume storico non verificato — unità sconosciuta')).toBeInTheDocument();
    // S2 senza volume recuperabile
    expect(within(dbHistory).getByText('20 × 10')).toBeInTheDocument();
    expect(within(dbHistory).getByText('Semantica non verificabile')).toBeInTheDocument();
    expect(within(dbHistory).getAllByText('Valore storico — unità non verificabile')).toHaveLength(2);
    // S3 corrotto e null (nessuna unità dedotta dal catalogo)
    expect(within(dbHistory).getByText('18 × 10')).toBeInTheDocument();
    expect(within(dbHistory).getByText('16 × 10')).toBeInTheDocument();
    expect(within(dbHistory).queryByText('18 kg/lato')).not.toBeInTheDocument();
    expect(within(dbHistory).queryByText('16 kg/lato')).not.toBeInTheDocument();
    expect(within(dbHistory).getAllByText('Snapshot non valido')).toHaveLength(2);
    expect(within(dbHistory).getAllByText('Vol —')).toHaveLength(3);

    // I manualSnapshot corrotti/null restano intatti nello storage senza riparazione o cancellazione da UI/adapter
    const persistedAfterRender = JSON.parse(
      window.localStorage.getItem(STORAGE_KEYS.VARIANT_WEIGHTS) || '{}'
    ) as Record<string, ExerciseVariantStats>;
    const persistedHistory = persistedAfterRender.panca_manubri?.history || [];
    expect(persistedHistory[3]?.manualSnapshot).toEqual(invalidManualCorrupt);
    expect(persistedHistory[4]?.manualSnapshot).toBeNull();
  });

  it('12 & 13. Non ponderabile: nessun contributo a volume verificato e metrica specifica dell’esercizio conservata', () => {
    const airBikeSnap: ExerciseSemanticSnapshot = {
      formulaVersion: 1,
      variantResolved: true,
      resolvedVariantId: 'air_bike',
      volumeSemantics: 'non_ponderable',
      metricKind: 'cardio',
      defaultUnit: 'calorie',
      category: 'cardio',
      equipment: 'air_bike',
      parentPattern: 'cardio',
      is1RmEligible: false,
      isProgressionEligible: false,
      isWeightedVolumeEligible: false,
      isDynamicBodyweightStrength: false,
      recordedVolumeKg: 0
    };
    const plankSnap: ExerciseSemanticSnapshot = {
      formulaVersion: 1,
      variantResolved: true,
      resolvedVariantId: 'plank_isometrico',
      volumeSemantics: 'non_ponderable',
      metricKind: 'isometric',
      defaultUnit: 'secondi',
      category: 'core',
      equipment: 'corpo libero',
      parentPattern: 'core',
      is1RmEligible: false,
      isProgressionEligible: false,
      isWeightedVolumeEligible: false,
      isDynamicBodyweightStrength: false,
      recordedVolumeKg: 0
    };

    const mutatedVariants = INITIAL_EXERCISE_VARIANTS.map(v =>
      v.id === 'air_bike' ? { ...v, defaultUnit: 'kg' as const, category: 'fondamentale' as const } : v
    );

    const session = makeSession({
      id: 'sess_non_pond',
      exerciseLogs: [
        {
          variantId: 'air_bike',
          variantName: 'Air bike (Echo / Assault Bike)',
          isFondamentale: false,
          sets: [{ setNumber: 1, targetWeight: 30, actualWeight: 30, targetReps: 1, actualReps: 1, completed: true }],
          semanticSnapshot: airBikeSnap
        },
        {
          variantId: 'plank_isometrico',
          variantName: 'Plank (a terra o zavorrato)',
          isFondamentale: false,
          sets: [{ setNumber: 1, targetWeight: 0, actualWeight: 0, targetReps: 60, actualReps: 60, completed: true }],
          semanticSnapshot: plankSnap
        }
      ]
    });

    const statsMap = rebuildVariantWeightsFromHistory({
      sessionLogs: [session],
      existingVariantWeights: {},
      variants: mutatedVariants,
      userProfile: DEFAULT_PROFILE,
      prsResetAt: null
    });

    window.localStorage.setItem(STORAGE_KEYS.VARIANTS, JSON.stringify(mutatedVariants));
    window.localStorage.setItem(STORAGE_KEYS.SESSION_LOGS, JSON.stringify([session]));
    window.localStorage.setItem(STORAGE_KEYS.VARIANT_WEIGHTS, JSON.stringify(statsMap));

    renderWeightTrackingView();

    const airBikeCard = getCard('Air bike (Echo / Assault Bike)');
    fireEvent.click(within(airBikeCard).getByRole('button', { name: /Dettagli & storico/i }));
    expect(within(airBikeCard).getByText('30 cal')).toBeInTheDocument();
    expect(within(airBikeCard).getByText('Vol —')).toBeInTheDocument();
    expect(within(airBikeCard).getByText('Non ponderabile')).toBeInTheDocument();
    expect(within(airBikeCard).queryByText('Vol 0 kg')).not.toBeInTheDocument();

    const plankCard = getCard('Plank (a terra o zavorrato)');
    fireEvent.click(within(plankCard).getByRole('button', { name: /Dettagli & storico/i }));
    expect(within(plankCard).getByText('0 kg zavorra · 60 s')).toBeInTheDocument();
    expect(within(plankCard).getByText('Vol —')).toBeInTheDocument();
    expect(within(plankCard).getByText('Non ponderabile')).toBeInTheDocument();
  });

  it('14. Variante non risolta: esclude volume e mostra Variante non risolta senza leggere catalogo corrente', () => {
    const unresolvedSnap: ExerciseSemanticSnapshot = {
      formulaVersion: 1,
      variantResolved: false,
      volumeSemantics: 'unresolved',
      is1RmEligible: false,
      isProgressionEligible: false,
      isWeightedVolumeEligible: false,
      isDynamicBodyweightStrength: false,
      recordedVolumeKg: 0
    };

    const stats: Record<string, ExerciseVariantStats> = {
      back_squat: {
        variantId: 'back_squat',
        variantName: 'Back squat',
        maxWeightKg: 80,
        lastUsedWeightKg: 80,
        lastUsedReps: 5,
        lastTrainedDate: '2026-11-15T10:00:00.000Z',
        progressionStreak: 0,
        history: [
          {
            date: '2026-11-15T10:00:00.000Z',
            sets: [{ weight: 80, reps: 5, completed: true }],
            maxWeight: 80,
            volumeKg: 0,
            volumeSemantics: 'unresolved',
            source: 'manual',
            timestampMs: Date.parse('2026-11-15T10:00:00.000Z'),
            manualSnapshot: unresolvedSnap
          }
        ]
      }
    };

    window.localStorage.setItem(STORAGE_KEYS.VARIANT_WEIGHTS, JSON.stringify(stats));
    renderWeightTrackingView();

    const squatCard = getCard('Back squat');
    fireEvent.click(within(squatCard).getByRole('button', { name: /Dettagli & storico/i }));

    const squatHistory = getExpandedHistorySection(squatCard);
    expect(within(squatHistory).getByText('80 × 5')).toBeInTheDocument();
    expect(within(squatHistory).queryByText(/rip/)).not.toBeInTheDocument();
    expect(within(squatHistory).queryByText(/kg/)).not.toBeInTheDocument();
    expect(within(squatHistory).getByText('Vol —')).toBeInTheDocument();
    expect(within(squatHistory).getByText('Variante non risolta')).toBeInTheDocument();
    expect(within(squatHistory).queryByText('400')).not.toBeInTheDocument();
  });

  it('15. Ponderabile con volume zero reale: mostra Vol 0 kg (distinto da — / non verificabile)', () => {
    const zeroPonderableSnap: ExerciseSemanticSnapshot = {
      formulaVersion: 1,
      variantResolved: true,
      resolvedVariantId: 'back_squat',
      volumeSemantics: 'ponderable',
      metricKind: 'weighted_bilateral',
      defaultUnit: 'kg',
      category: 'fondamentale',
      equipment: 'bilanciere',
      parentPattern: 'squat',
      is1RmEligible: true,
      isProgressionEligible: true,
      isWeightedVolumeEligible: true,
      isDynamicBodyweightStrength: false,
      recordedVolumeKg: 0
    };

    const stats: Record<string, ExerciseVariantStats> = {
      back_squat: {
        variantId: 'back_squat',
        variantName: 'Back squat',
        maxWeightKg: 0,
        lastUsedWeightKg: 0,
        lastUsedReps: 10,
        lastTrainedDate: '2026-11-15T10:00:00.000Z',
        progressionStreak: 0,
        history: [
          {
            date: '2026-11-15T10:00:00.000Z',
            sets: [{ weight: 0, reps: 10, completed: true }],
            maxWeight: 0,
            volumeKg: 0,
            volumeSemantics: 'ponderable',
            source: 'manual',
            timestampMs: Date.parse('2026-11-15T10:00:00.000Z'),
            manualSnapshot: zeroPonderableSnap
          }
        ]
      }
    };

    window.localStorage.setItem(STORAGE_KEYS.VARIANT_WEIGHTS, JSON.stringify(stats));
    renderWeightTrackingView();

    const squatCard = getCard('Back squat');
    fireEvent.click(within(squatCard).getByRole('button', { name: /Dettagli & storico/i }));

    expect(within(squatCard).getByText('Vol 0 kg')).toBeInTheDocument();
    expect(within(squatCard).getByLabelText('Volume verificato: 0 kg')).toBeInTheDocument();
    expect(within(squatCard).queryByText('Vol —')).not.toBeInTheDocument();
  });

  it('16. Più blocchi della stessa variante nella stessa seduta: somma senza perdita/duplicazione e rileva blocchi misti/S3', () => {
    const snapBlock1: ExerciseSemanticSnapshot = {
      formulaVersion: 1,
      variantResolved: true,
      resolvedVariantId: 'panca_manubri',
      volumeSemantics: 'ponderable',
      metricKind: 'weighted_per_side',
      defaultUnit: 'kg_lato',
      category: 'fondamentale',
      equipment: 'manubri',
      parentPattern: 'bench',
      is1RmEligible: true,
      isProgressionEligible: true,
      isWeightedVolumeEligible: true,
      isDynamicBodyweightStrength: false,
      recordedVolumeKg: 240
    };
    const snapBlock2: ExerciseSemanticSnapshot = {
      ...snapBlock1,
      recordedVolumeKg: 200
    };

    const multiBlockSession = makeSession({
      id: 'sess_multi_block',
      exerciseLogs: [
        {
          variantId: 'panca_manubri',
          variantName: 'Panca piana con manubri',
          isFondamentale: true,
          sets: [{ setNumber: 1, targetWeight: 24, actualWeight: 24, targetReps: 10, actualReps: 10, completed: true }],
          semanticSnapshot: snapBlock1
        },
        {
          variantId: 'panca_manubri',
          variantName: 'Panca piana con manubri',
          isFondamentale: true,
          sets: [{ setNumber: 1, targetWeight: 20, actualWeight: 20, targetReps: 10, actualReps: 10, completed: true }],
          semanticSnapshot: snapBlock2
        }
      ]
    });

    const statsMap = rebuildVariantWeightsFromHistory({
      sessionLogs: [multiBlockSession],
      existingVariantWeights: {},
      variants: INITIAL_EXERCISE_VARIANTS,
      userProfile: DEFAULT_PROFILE,
      prsResetAt: null
    });

    const res = resolveHistoryEntryVolumePresentation({
      entry: statsMap.panca_manubri.history[0],
      variantId: 'panca_manubri',
      sessionLogs: [multiBlockSession]
    });
    expect(res.kind).toBe('s1_ponderable');
    expect(res.verifiedVolumeKgPerSide).toBe(440);
    expect(res.verifiedVolumeKg).toBeNull();
    expect(res.compactText).toBe('Vol 440 kg/lato');

    // Se un blocco su due è S3 corrotto -> intera correlazione passa a S3
    const s3MixedBlocksSession = makeSession({
      id: 'sess_multi_s3',
      exerciseLogs: [
        multiBlockSession.exerciseLogs[0],
        {
          ...multiBlockSession.exerciseLogs[1],
          semanticSnapshot: { formulaVersion: 2 } as unknown as ExerciseSemanticSnapshot
        }
      ]
    });
    const resS3 = resolveHistoryEntryVolumePresentation({
      entry: {
        ...statsMap.panca_manubri.history[0],
        sessionId: 'sess_multi_s3'
      },
      variantId: 'panca_manubri',
      sessionLogs: [s3MixedBlocksSession]
    });
    expect(resS3.kind).toBe('s3_invalid');
    expect(resS3.statusLabel).toBe('Snapshot non valido');

    // Se un blocco su due è S2 (senza snapshot) -> marca come non verificato con nota blocchi misti
    const s1PlusS2Session = makeSession({
      id: 'sess_multi_s1_s2',
      exerciseLogs: [
        multiBlockSession.exerciseLogs[0],
        {
          variantId: 'panca_manubri',
          variantName: 'Panca piana con manubri',
          isFondamentale: true,
          sets: [{ setNumber: 1, targetWeight: 20, actualWeight: 20, targetReps: 10, actualReps: 10, completed: true }]
        }
      ]
    });
    const resS1S2 = resolveHistoryEntryVolumePresentation({
      entry: {
        ...statsMap.panca_manubri.history[0],
        sessionId: 'sess_multi_s1_s2',
        volumeKg: 440
      },
      variantId: 'panca_manubri',
      sessionLogs: [s1PlusS2Session]
    });
    expect(resS1S2.kind).toBe('s2_unverified_volume');
    expect(resS1S2.verifiedVolumeKg).toBeNull();
    expect(resS1S2.verifiedVolumeKgPerSide).toBeNull();
    expect(resS1S2.mixedBlocksNote).toBe('Seduta con blocchi misti (alcuni privi di snapshot)');

    // Se stessa variante ha un blocco kg e un blocco kg_lato nella stessa seduta -> separati senza somma mista né x2
    const mixedUnitsSession = makeSession({
      id: 'sess_multi_units',
      exerciseLogs: [
        {
          variantId: 'panca_manubri',
          variantName: 'Panca piana con manubri',
          isFondamentale: true,
          sets: [{ setNumber: 1, targetWeight: 30, actualWeight: 30, targetReps: 10, actualReps: 10, completed: true }],
          semanticSnapshot: {
            ...snapBlock1,
            metricKind: 'weighted_bilateral',
            defaultUnit: 'kg',
            recordedVolumeKg: 300
          }
        },
        {
          variantId: 'panca_manubri',
          variantName: 'Panca piana con manubri',
          isFondamentale: true,
          sets: [{ setNumber: 1, targetWeight: 12, actualWeight: 12, targetReps: 10, actualReps: 10, completed: true }],
          semanticSnapshot: {
            ...snapBlock1,
            recordedVolumeKg: 120
          }
        }
      ]
    });
    const resMixedUnits = resolveHistoryEntryVolumePresentation({
      entry: {
        ...statsMap.panca_manubri.history[0],
        sessionId: 'sess_multi_units'
      },
      variantId: 'panca_manubri',
      sessionLogs: [mixedUnitsSession]
    });
    expect(resMixedUnits.kind).toBe('s1_ponderable');
    expect(resMixedUnits.verifiedVolumeKg).toBe(300);
    expect(resMixedUnits.verifiedVolumeKgPerSide).toBe(120);
    expect(resMixedUnits.compactText).toBe('Vol 300 kg + 120 kg/lato');
  });

  it('17 & 18. Cronologia mista e non-regressione su PR, 1RM, reset e accesibilità non-solo-colore', () => {
    const squatS1Snap: ExerciseSemanticSnapshot = {
      formulaVersion: 1,
      variantResolved: true,
      resolvedVariantId: 'back_squat',
      volumeSemantics: 'ponderable',
      metricKind: 'weighted_bilateral',
      defaultUnit: 'kg',
      category: 'fondamentale',
      equipment: 'bilanciere',
      parentPattern: 'squat',
      is1RmEligible: true,
      isProgressionEligible: true,
      isWeightedVolumeEligible: true,
      isDynamicBodyweightStrength: false,
      recordedVolumeKg: 500
    };
    const squatNonPondSnap: ExerciseSemanticSnapshot = {
      formulaVersion: 1,
      variantResolved: true,
      resolvedVariantId: 'back_squat',
      volumeSemantics: 'non_ponderable',
      metricKind: 'isometric',
      defaultUnit: 'secondi',
      category: 'core',
      equipment: 'bilanciere',
      parentPattern: 'squat',
      is1RmEligible: false,
      isProgressionEligible: false,
      isWeightedVolumeEligible: false,
      isDynamicBodyweightStrength: false,
      recordedVolumeKg: 0
    };

    const mixedSessions: WorkoutSessionLog[] = [
      makeSession({
        id: 'sess_mix_1',
        date: '2026-11-18T10:00:00.000Z',
        startTime: Date.parse('2026-11-18T10:00:00.000Z'),
        endTime: Date.parse('2026-11-18T10:45:00.000Z'),
        exerciseLogs: [
          {
            variantId: 'back_squat',
            variantName: 'Back squat',
            isFondamentale: true,
            sets: [{ setNumber: 1, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: true }],
            semanticSnapshot: squatS1Snap
          }
        ]
      }),
      makeSession({
        id: 'sess_mix_2',
        date: '2026-11-16T10:00:00.000Z',
        startTime: Date.parse('2026-11-16T10:00:00.000Z'),
        endTime: Date.parse('2026-11-16T10:45:00.000Z'),
        exerciseLogs: [
          {
            variantId: 'back_squat',
            variantName: 'Back squat',
            isFondamentale: false,
            sets: [{ setNumber: 1, targetWeight: 40, actualWeight: 40, targetReps: 30, actualReps: 30, completed: true }],
            semanticSnapshot: squatNonPondSnap
          }
        ]
      }),
      makeSession({
        id: 'sess_mix_3',
        date: '2026-11-14T10:00:00.000Z',
        startTime: Date.parse('2026-11-14T10:00:00.000Z'),
        endTime: Date.parse('2026-11-14T10:45:00.000Z'),
        exerciseLogs: [
          {
            variantId: 'back_squat',
            variantName: 'Back squat',
            isFondamentale: true,
            sets: [{ setNumber: 1, targetWeight: 90, actualWeight: 90, targetReps: 5, actualReps: 5, completed: true }]
          }
        ]
      }),
      makeSession({
        id: 'sess_mix_4',
        date: '2026-11-12T10:00:00.000Z',
        startTime: Date.parse('2026-11-12T10:00:00.000Z'),
        endTime: Date.parse('2026-11-12T10:45:00.000Z'),
        exerciseLogs: [
          {
            variantId: 'back_squat',
            variantName: 'Back squat',
            isFondamentale: true,
            sets: [{ setNumber: 1, targetWeight: 80, actualWeight: 80, targetReps: 5, actualReps: 5, completed: true }],
            semanticSnapshot: { formulaVersion: 0 } as unknown as ExerciseSemanticSnapshot
          }
        ]
      })
    ];

    const statsMap = rebuildVariantWeightsFromHistory({
      sessionLogs: mixedSessions,
      existingVariantWeights: {},
      variants: INITIAL_EXERCISE_VARIANTS,
      userProfile: DEFAULT_PROFILE,
      prsResetAt: null
    });

    window.localStorage.setItem(STORAGE_KEYS.SESSION_LOGS, JSON.stringify(mixedSessions));
    window.localStorage.setItem(STORAGE_KEYS.VARIANT_WEIGHTS, JSON.stringify(statsMap));

    renderWeightTrackingView();
    const squatCard = getCard('Back squat');

    // KPI PR, Ultimo, 1RM invariati (non-regressione)
    expect(within(squatCard).getAllByText('100 kg').length).toBeGreaterThanOrEqual(2);
    expect(within(squatCard).getByText('116.7 kg')).toBeInTheDocument();

    fireEvent.click(within(squatCard).getByRole('button', { name: /Dettagli & storico/i }));

    // Ogni riga mantiene la propria classificazione testuale esplicita (non solo colore)
    expect(within(squatCard).getByText('Vol 500 kg')).toBeInTheDocument();
    expect(within(squatCard).getByText('40 kg · 30 s')).toBeInTheDocument();
    expect(within(squatCard).getByText('Non ponderabile')).toBeInTheDocument();
    expect(within(squatCard).getByText('90 × 5')).toBeInTheDocument();
    expect(within(squatCard).getByText('Valore storico — unità non verificabile')).toBeInTheDocument();
    expect(within(squatCard).getByText('Semantica non verificabile')).toBeInTheDocument();
    expect(within(squatCard).getByText('80 × 5')).toBeInTheDocument();
    expect(within(squatCard).getByText('Snapshot non valido')).toBeInTheDocument();
    expect(within(squatCard).getAllByText('Vol —')).toHaveLength(3);
  });

  it('A23A-01 & A23A-02: metrica primaria senza fallback al catalogo e separazione aggregazioni S1 kg / S1 kg_lato / S2 unità sconosciuta / S3 / non ponderabile', () => {
    const mutatedCardioVariant: ExerciseVariant = {
      ...INITIAL_EXERCISE_VARIANTS.find(v => v.id === 'panca_manubri')!,
      defaultUnit: 'calorie',
      category: 'cardio',
      equipment: 'air_bike'
    };

    // S2 manuale e S2 sessione immuni a mutazioni del catalogo (nessun fallback a 'cal' o 'kg_lato')
    const s2ManualEntry: VariantWeightHistoryEntry = {
      date: '2026-11-10T10:00:00.000Z',
      sets: [{ weight: 24, reps: 8, completed: true }],
      maxWeight: 24,
      volumeKg: 192,
      source: 'manual',
      timestampMs: Date.parse('2026-11-10T10:00:00.000Z')
    };
    const s2ManualPres = resolveHistoryEntryVolumePresentation({
      entry: s2ManualEntry,
      variantId: 'panca_manubri'
    });
    const s2ManualPrimary = resolveExpandedHistoryPrimaryMetric(
      s2ManualEntry,
      s2ManualPres.primaryMetricContext
    );
    expect(
      formatExpandedHistoryPrimaryValue(s2ManualEntry, s2ManualPres.primaryMetricContext)
    ).toBe('24 × 8');
    expect(s2ManualPrimary.statusLabel).toBe('Valore storico — unità non verificabile');
    expect(s2ManualPrimary.isVerified).toBe(false);

    // S2 privo di valori grezzi recuperabili -> '—' + 'Semantica non verificabile'
    const s2EmptyEntry: VariantWeightHistoryEntry = {
      date: '2026-11-09T10:00:00.000Z',
      sets: [],
      maxWeight: 0,
      volumeKg: 0,
      source: 'legacy',
      timestampMs: Date.parse('2026-11-09T10:00:00.000Z')
    };
    const s2EmptyPres = resolveHistoryEntryVolumePresentation({
      entry: s2EmptyEntry,
      variantId: 'panca_manubri'
    });
    const s2EmptyPrimary = resolveExpandedHistoryPrimaryMetric(
      s2EmptyEntry,
      s2EmptyPres.primaryMetricContext
    );
    expect(s2EmptyPrimary.text).toBe('—');
    expect(s2EmptyPrimary.statusLabel).toBe('Semantica non verificabile');
    expect(s2EmptyPres.unverifiedHistoricalVolumeUnknownUnit).toBeNull();

    // S3 corrotto su variante mutata -> mai 'cal' né 'kg/lato'
    const s3ManualEntry: VariantWeightHistoryEntry = {
      date: '2026-11-08T10:00:00.000Z',
      sets: [{ weight: 20, reps: 10, completed: true }],
      maxWeight: 20,
      volumeKg: 200,
      source: 'manual',
      timestampMs: Date.parse('2026-11-08T10:00:00.000Z'),
      manualSnapshot: { formulaVersion: 99 } as unknown as ExerciseSemanticSnapshot
    };
    const s3Model = buildVariantPresentation({
      variant: mutatedCardioVariant,
      stats: {
        variantId: 'panca_manubri',
        variantName: 'Panca piana con manubri',
        maxWeightKg: 24,
        lastUsedWeightKg: 24,
        lastUsedReps: 8,
        lastTrainedDate: '2026-11-10T10:00:00.000Z',
        progressionStreak: 0,
        history: [s2ManualEntry, s2EmptyEntry, s3ManualEntry]
      },
      userProfile: DEFAULT_PROFILE,
      prsResetAt: null,
      estimated1RM: 0
    });
    const s3Primary = resolveExpandedHistoryPrimaryMetric(
      s3Model.classifiedHistory[2].entry,
      s3Model.classifiedHistory[2].volumePresentation.primaryMetricContext
    );
    expect(s3Primary.text).toBe('20 × 10');
    expect(s3Primary.text).not.toMatch(/cal|kg/);
    expect(s3Primary.statusLabel).toBe('Snapshot non valido');

    // Aggregazione mista: S1 kg + S1 kg_lato + 2x S2 sconosciuto + S2 vuoto + S3 + non_ponderable + unresolved
    const s1KgPres = resolveHistoryEntryVolumePresentation({
      entry: {
        date: '2026-11-18T10:00:00.000Z',
        sets: [{ weight: 100, reps: 5, completed: true }],
        maxWeight: 100,
        volumeKg: 500,
        source: 'manual',
        manualSnapshot: {
          formulaVersion: 1,
          variantResolved: true,
          resolvedVariantId: 'back_squat',
          volumeSemantics: 'ponderable',
          metricKind: 'weighted_bilateral',
          defaultUnit: 'kg',
          is1RmEligible: true,
          isProgressionEligible: true,
          isWeightedVolumeEligible: true,
          isDynamicBodyweightStrength: false,
          recordedVolumeKg: 500
        }
      }
    });
    const s1PerSidePres = resolveHistoryEntryVolumePresentation({
      entry: {
        date: '2026-11-18T10:00:00.000Z',
        sets: [{ weight: 24, reps: 10, completed: true }],
        maxWeight: 24,
        volumeKg: 240,
        source: 'manual',
        manualSnapshot: {
          formulaVersion: 1,
          variantResolved: true,
          resolvedVariantId: 'panca_manubri',
          volumeSemantics: 'ponderable',
          metricKind: 'weighted_per_side',
          defaultUnit: 'kg_lato',
          is1RmEligible: true,
          isProgressionEligible: true,
          isWeightedVolumeEligible: true,
          isDynamicBodyweightStrength: false,
          recordedVolumeKg: 240
        }
      }
    });
    const s1NonPondPres = resolveHistoryEntryVolumePresentation({
      entry: {
        date: '2026-11-18T10:00:00.000Z',
        sets: [{ weight: 30, reps: 1, completed: true }],
        maxWeight: 30,
        volumeKg: 0,
        source: 'manual',
        manualSnapshot: {
          formulaVersion: 1,
          variantResolved: true,
          resolvedVariantId: 'air_bike',
          volumeSemantics: 'non_ponderable',
          metricKind: 'cardio',
          defaultUnit: 'calorie',
          is1RmEligible: false,
          isProgressionEligible: false,
          isWeightedVolumeEligible: false,
          isDynamicBodyweightStrength: false,
          recordedVolumeKg: 0
        }
      }
    });
    const s1UnresolvedPres = resolveHistoryEntryVolumePresentation({
      entry: {
        date: '2026-11-18T10:00:00.000Z',
        sets: [{ weight: 80, reps: 5, completed: true }],
        maxWeight: 80,
        volumeKg: 0,
        source: 'manual',
        manualSnapshot: {
          formulaVersion: 1,
          variantResolved: false,
          volumeSemantics: 'unresolved',
          is1RmEligible: false,
          isProgressionEligible: false,
          isWeightedVolumeEligible: false,
          isDynamicBodyweightStrength: false,
          recordedVolumeKg: 0
        }
      }
    });
    const secondS2WarmPres = resolveHistoryEntryVolumePresentation({
      entry: {
        date: '2026-11-05T10:00:00.000Z',
        sets: [{ weight: 50, reps: 10, completed: true }],
        maxWeight: 50,
        volumeKg: 500,
        source: 'manual'
      }
    });

    const summary = summarizeHistoryVolumeSemantics([
      s1KgPres,
      s1PerSidePres,
      s2ManualPres,
      secondS2WarmPres,
      s2EmptyPres,
      s3Model.classifiedHistory[2].volumePresentation,
      s1NonPondPres,
      s1UnresolvedPres
    ]);

    expect(summary).toEqual({
      verifiedVolumeKg: 500,
      verifiedVolumeKgPerSide: 240,
      unverifiedHistoricalVolumeUnknownUnit: 692,
      s1PonderableCount: 1 + 1,
      s1NonPonderableCount: 1,
      s1UnresolvedCount: 1,
      s2WithHistoricalVolumeCount: 2,
      s2MissingCount: 1,
      s3InvalidCount: 1
    });
  });
});
