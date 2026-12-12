// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, within } from '@testing-library/react';
import { ThemeProvider } from '../context/ThemeContext';
import { WorkoutProvider, useWorkout } from '../context/WorkoutContext';
import { HeartRateProvider } from '../context/HeartRateContext';
import { VariantSelectorModal } from '../components/VariantSelectorModal';
import { INITIAL_EXERCISE_VARIANTS } from '../data/defaultVariants';
import { DEFAULT_USER_PROFILE } from '../utils/calorieCalculator';
import { STORAGE_KEYS } from '../utils/storagePersistence';
import {
  buildExerciseSemanticSnapshot,
  buildManualSemanticSnapshot
} from '../utils/semanticSnapshot';
import {
  getLatestCompletedWeightFromSessions,
  rebuildVariantWeightsFromHistory
} from '../utils/weightStats';
import { resolveHistoryEntryVolumePresentation } from '../utils/volumePresentation';
import type {
  CardioUserProfile,
  ExerciseLogItem,
  ExerciseVariantStats,
  SetEntry,
  VariantWeightHistoryEntry,
  WorkoutSessionLog
} from '../types/workout';

const PROFILE: CardioUserProfile = {
  ...DEFAULT_USER_PROFILE,
  gender: 'uomo',
  weightKg: 75,
  heightCm: 175,
  age: 30
};

const BASE_NOW = new Date(2026, 11, 8, 15, 0, 0, 0).getTime();

function withS1Snapshot(item: ExerciseLogItem): ExerciseLogItem {
  return {
    ...item,
    semanticSnapshot: buildExerciseSemanticSnapshot({
      item,
      variants: INITIAL_EXERCISE_VARIANTS,
      userProfile: PROFILE
    })
  };
}

function makeCompletedSets(
  count: number,
  weight: number | null,
  reps: number | null
): SetEntry[] {
  return Array.from({ length: count }, (_, idx) => ({
    setNumber: idx + 1,
    targetWeight: weight ?? 0,
    actualWeight: weight,
    targetReps: reps ?? 0,
    actualReps: reps,
    completed: true
  }));
}

function makeSession(overrides: Partial<WorkoutSessionLog> = {}): WorkoutSessionLog {
  const defaultTs = new Date(2026, 11, 1, 10, 0, 0, 0).getTime();
  const defaultDate = overrides.date ?? new Date(defaultTs).toISOString();
  const parsed = Date.parse(defaultDate);
  const baseStart =
    'startTime' in overrides
      ? (overrides.startTime as number)
      : Number.isFinite(parsed) && parsed > 0
      ? parsed
      : defaultTs;
  const baseEnd =
    'endTime' in overrides
      ? overrides.endTime
      : typeof baseStart === 'number' && Number.isFinite(baseStart) && baseStart > 0
      ? baseStart + 45 * 60 * 1000
      : undefined;

  return {
    id: 'sess_b211',
    routineId: 'r_b211',
    routineTitle: 'Seduta B2.1.1',
    dayKey: 'lun',
    date: defaultDate,
    startTime: baseStart,
    endTime: baseEnd,
    durationSec: 2700,
    completed: true,
    exerciseLogs: [],
    totalActualRestSec: 0,
    averageRestSec: 0,
    restPeriods: [],
    ...overrides
  };
}

function makeManualEntry(params: {
  variantId: string;
  weight: number | null;
  reps: number | null;
  date: string;
  timestampMs?: number;
}): VariantWeightHistoryEntry {
  const variant = INITIAL_EXERCISE_VARIANTS.find(v => v.id === params.variantId);
  const snap = buildManualSemanticSnapshot({
    variantId: params.variantId,
    variantName: variant?.name ?? params.variantId,
    resolvedVariant: variant ?? null,
    weightKg: params.weight,
    reps: params.reps,
    userProfile: PROFILE
  });
  return {
    date: params.date,
    ...(params.timestampMs !== undefined ? { timestampMs: params.timestampMs } : {}),
    source: 'manual',
    manualSnapshot: snap,
    sets: [{ weight: params.weight, reps: params.reps, completed: true }],
    maxWeight: params.weight,
    volumeKg: snap.recordedVolumeKg
  };
}

function makeLegacyEntry(params: {
  variantId: string;
  weight: number | null;
  reps: number | null;
  date: string;
  timestampMs?: number;
  volumeKg?: number | null;
  volumeSemantics?: VariantWeightHistoryEntry['volumeSemantics'];
}): VariantWeightHistoryEntry {
  const volume =
    params.volumeKg !== undefined
      ? params.volumeKg
      : params.weight !== null && params.reps !== null
      ? params.weight * params.reps
      : 0;
  return {
    date: params.date,
    ...(params.timestampMs !== undefined ? { timestampMs: params.timestampMs } : {}),
    sets: [{ weight: params.weight, reps: params.reps, completed: true }],
    maxWeight: params.weight,
    volumeKg: volume,
    ...(params.volumeSemantics ? { volumeSemantics: params.volumeSemantics } : {})
  };
}

function renderWithProviders(ui: React.ReactElement) {
  return render(
    <ThemeProvider>
      <WorkoutProvider>
        <HeartRateProvider>{ui}</HeartRateProvider>
      </WorkoutProvider>
    </ThemeProvider>
  );
}

function getQuickPickButtons(): HTMLButtonElement[] {
  const heading = screen.getByText('Scelta Rapida (Recenti & Fondamentali)');
  const container = heading.parentElement?.parentElement;
  if (!container) {
    throw new Error('Quick Picks container non trovato');
  }
  return Array.from(container.querySelectorAll('button'));
}

describe('FASE C.8.2-B2.1.1 — Correzione mirata B21A-F1 (Quick Picks) e B21A-F2 (rebuildVariantWeightsFromHistory)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(BASE_NOW);
    window.localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('T-B211-F1-01 — Quick Picks rispetta gli stati di ambiguità temporale (stesso timestampMs, date-only vs instant, untimed discordante) senza fallback a v.equipment ed è coerente con la lista principale', () => {
    const tTie = new Date(2026, 11, 5, 18, 0, 0, 0).getTime();
    const tSameDayInstant = new Date(2026, 11, 4, 17, 30, 0, 0).getTime();
    const tOlderVerified = new Date(2026, 11, 1, 10, 0, 0, 0).getTime();

    const storedWeights: Record<string, ExerciseVariantStats> = {
      // 1. Due record manuali allo stesso timestampMs con valori discordanti -> 'Pari data'
      back_squat: {
        variantId: 'back_squat',
        variantName: 'Back squat',
        maxWeightKg: 140,
        lastUsedWeightKg: null,
        lastUsedReps: null,
        lastTrainedDate: '',
        progressionStreak: 0,
        history: [
          makeManualEntry({
            variantId: 'back_squat',
            weight: 120,
            reps: 5,
            date: new Date(tTie).toISOString(),
            timestampMs: tTie
          }),
          makeManualEntry({
            variantId: 'back_squat',
            weight: 140,
            reps: 3,
            date: new Date(tTie).toISOString(),
            timestampMs: tTie
          })
        ]
      },
      // 2. Mix date-only e instant nello stesso giorno con valori discordanti -> 'Pari data'
      panca_piana: {
        variantId: 'panca_piana',
        variantName: 'Panca piana bilanciere',
        maxWeightKg: 100,
        lastUsedWeightKg: null,
        lastUsedReps: null,
        lastTrainedDate: '',
        progressionStreak: 0,
        history: [
          makeManualEntry({
            variantId: 'panca_piana',
            weight: 90,
            reps: 5,
            date: '2026-12-04'
          }),
          makeManualEntry({
            variantId: 'panca_piana',
            weight: 100,
            reps: 3,
            date: new Date(tSameDayInstant).toISOString(),
            timestampMs: tSameDayInstant
          })
        ]
      },
      // 3. Untimed discordanti -> 'Non determinabile'
      trazioni_sbarra: {
        variantId: 'trazioni_sbarra',
        variantName: 'Trazioni alla sbarra',
        maxWeightKg: 20,
        lastUsedWeightKg: null,
        lastUsedReps: null,
        lastTrainedDate: '',
        progressionStreak: 0,
        history: [
          makeLegacyEntry({
            variantId: 'trazioni_sbarra',
            weight: 10,
            reps: 8,
            date: 'data-invalida-1'
          }),
          makeLegacyEntry({
            variantId: 'trazioni_sbarra',
            weight: 20,
            reps: 6,
            date: 'data-invalida-2'
          })
        ]
      },
      // 4. Shared value concordante nello stesso giorno (date-only vs instant) -> valore concordante, NON 'Pari data'
      military_press: {
        variantId: 'military_press',
        variantName: 'Military press',
        maxWeightKg: 60,
        lastUsedWeightKg: 60,
        lastUsedReps: 6,
        lastTrainedDate: '2026-12-01',
        progressionStreak: 0,
        history: [
          makeManualEntry({
            variantId: 'military_press',
            weight: 60,
            reps: 6,
            date: '2026-12-01'
          }),
          makeManualEntry({
            variantId: 'military_press',
            weight: 60,
            reps: 6,
            date: new Date(tOlderVerified).toISOString(),
            timestampMs: tOlderVerified
          })
        ]
      },
      // 5. Verified 0 kg zavorra -> '0 kg zavorra'
      trazioni_chinup: {
        variantId: 'trazioni_chinup',
        variantName: 'Trazioni supine (Chin-up)',
        maxWeightKg: 0,
        lastUsedWeightKg: 0,
        lastUsedReps: 10,
        lastTrainedDate: '2026-12-03',
        progressionStreak: 0,
        history: [
          makeManualEntry({
            variantId: 'trazioni_chinup',
            weight: 0,
            reps: 10,
            date: '2026-12-03'
          })
        ]
      },
      // 6. Verified med_ball_reps -> '15 rip (6 kg)'
      wall_ball: {
        variantId: 'wall_ball',
        variantName: 'Wall ball shot (Palla medica 9/6kg)',
        maxWeightKg: 6,
        lastUsedWeightKg: 6,
        lastUsedReps: 15,
        lastTrainedDate: '2026-12-02',
        progressionStreak: 0,
        history: [
          makeManualEntry({
            variantId: 'wall_ball',
            weight: 6,
            reps: 15,
            date: '2026-12-02'
          })
        ]
      }
    };

    window.localStorage.setItem(STORAGE_KEYS.VARIANT_WEIGHTS, JSON.stringify(storedWeights));

    renderWithProviders(
      <VariantSelectorModal
        currentVariantId="back_squat"
        pattern="squat"
        isOpen={true}
        onClose={vi.fn()}
        onSelect={vi.fn()}
      />
    );

    const qpButtons = getQuickPickButtons();
    expect(qpButtons).toHaveLength(6);

    const findQpButton = (name: string) => {
      const btn = qpButtons.find(b => b.textContent?.includes(name));
      expect(btn, `Quick Pick per ${name} mancante`).toBeTruthy();
      return btn!;
    };

    // Ambigui: mai fallback silenzioso a v.equipment ('bilanciere' / 'sbarra')
    const squatQp = findQpButton('Back squat');
    expect(within(squatQp).getByText(/Pari data/)).toBeInTheDocument();
    expect(squatQp.textContent).not.toMatch(/· bilanciere/i);

    const benchQp = findQpButton('Panca piana bilanciere');
    expect(within(benchQp).getByText(/Pari data/)).toBeInTheDocument();
    expect(benchQp.textContent).not.toMatch(/· bilanciere/i);

    const pullupQp = findQpButton('Trazioni alla sbarra');
    expect(within(pullupQp).getByText(/Non determinabile/)).toBeInTheDocument();
    expect(pullupQp.textContent).not.toMatch(/· sbarra/i);

    // Concordante (shared_value) & verificati: mostrano metrica reale coerente con lista principale
    const ohpQp = findQpButton('Military press');
    expect(within(ohpQp).getByText(/60 kg/)).toBeInTheDocument();
    expect(ohpQp.textContent).not.toMatch(/Pari data/);

    const chinupQp = findQpButton('Trazioni supine');
    expect(within(chinupQp).getByText(/0 kg zavorra/)).toBeInTheDocument();

    const wbQp = findQpButton('Wall ball shot');
    expect(within(wbQp).getByText(/15 rip \(6 kg\)/)).toBeInTheDocument();

    // Verifica coerenza con la lista principale sotto
    const mainListBench = screen
      .getAllByRole('button', { name: /Panca piana bilanciere/i })
      .find(btn => !qpButtons.includes(btn as HTMLButtonElement));
    expect(mainListBench).toBeTruthy();
    expect(mainListBench!.textContent).toContain('Pari data');

    const mainListSquat = screen
      .getAllByRole('button', { name: /Back squat/i })
      .find(btn => !qpButtons.includes(btn as HTMLButtonElement));
    expect(mainListSquat).toBeTruthy();
    expect(mainListSquat!.textContent).toContain('Pari data');

    const mainListPullup = screen
      .getAllByRole('button', { name: /Trazioni alla sbarra/i })
      .find(btn => !qpButtons.includes(btn as HTMLButtonElement));
    expect(mainListPullup).toBeTruthy();
    expect(mainListPullup!.textContent).toContain('Non determinabile');
  });

  it('T-B211-F1-02 — Ordinamento Quick Picks usa il giorno canonico anche per varianti con ambiguità intra-day (non cade a 0 dietro giorni più vecchi)', () => {
    const tDec06 = new Date(2026, 11, 6, 10, 0, 0, 0).getTime();
    const tDec05Instant = new Date(2026, 11, 5, 16, 0, 0, 0).getTime();
    const tDec01 = new Date(2026, 11, 1, 10, 0, 0, 0).getTime();

    const storedWeights: Record<string, ExerciseVariantStats> = {
      // Giorno 2026-12-06 (più recente)
      stacco_rumeno_bilanciere: {
        variantId: 'stacco_rumeno_bilanciere',
        variantName: 'Stacco da terra rumeno (RDL bilanciere)',
        maxWeightKg: 180,
        lastUsedWeightKg: 180,
        lastUsedReps: 3,
        lastTrainedDate: new Date(tDec06).toISOString(),
        progressionStreak: 0,
        history: [
          makeManualEntry({
            variantId: 'stacco_rumeno_bilanciere',
            weight: 180,
            reps: 3,
            date: new Date(tDec06).toISOString(),
            timestampMs: tDec06
          })
        ]
      },
      // Giorno 2026-12-05 con ambiguità intra-day (date-only + instant discordanti): deve stare TRA 12-06 e 12-01!
      panca_piana: {
        variantId: 'panca_piana',
        variantName: 'Panca piana bilanciere',
        maxWeightKg: 105,
        lastUsedWeightKg: null,
        lastUsedReps: null,
        lastTrainedDate: '',
        progressionStreak: 0,
        history: [
          makeManualEntry({
            variantId: 'panca_piana',
            weight: 95,
            reps: 5,
            date: '2026-12-05'
          }),
          makeManualEntry({
            variantId: 'panca_piana',
            weight: 105,
            reps: 3,
            date: new Date(tDec05Instant).toISOString(),
            timestampMs: tDec05Instant
          })
        ]
      },
      // Giorno 2026-12-01 verificato (più vecchio)
      curl_bilanciere: {
        variantId: 'curl_bilanciere',
        variantName: 'Curl bilanciere',
        maxWeightKg: 40,
        lastUsedWeightKg: 40,
        lastUsedReps: 10,
        lastTrainedDate: new Date(tDec01).toISOString(),
        progressionStreak: 0,
        history: [
          makeManualEntry({
            variantId: 'curl_bilanciere',
            weight: 40,
            reps: 10,
            date: new Date(tDec01).toISOString(),
            timestampMs: tDec01
          })
        ]
      },
      // Untimed (ancora più in basso)
      alzate_laterali: {
        variantId: 'alzate_laterali',
        variantName: 'Alzate laterali con manubri',
        maxWeightKg: 12,
        lastUsedWeightKg: 12,
        lastUsedReps: 12,
        lastTrainedDate: 'legacy-senza-data',
        progressionStreak: 0,
        history: [
          makeLegacyEntry({
            variantId: 'alzate_laterali',
            weight: 12,
            reps: 12,
            date: 'legacy-senza-data'
          })
        ]
      }
    };

    window.localStorage.setItem(STORAGE_KEYS.VARIANT_WEIGHTS, JSON.stringify(storedWeights));

    renderWithProviders(
      <VariantSelectorModal
        currentVariantId="stacco_rumeno_bilanciere"
        pattern="thrust"
        isOpen={true}
        onClose={vi.fn()}
        onSelect={vi.fn()}
      />
    );

    const qpButtons = getQuickPickButtons();
    const namesInOrder = qpButtons.map(btn => btn.textContent || '');
    const idxDec06 = namesInOrder.findIndex(t => t.includes('Stacco da terra rumeno'));
    const idxDec05Ambig = namesInOrder.findIndex(t => t.includes('Panca piana bilanciere'));
    const idxDec01 = namesInOrder.findIndex(t => t.includes('Curl bilanciere'));
    const idxUntimed = namesInOrder.findIndex(t => t.includes('Alzate laterali'));

    expect(idxDec06).toBeGreaterThanOrEqual(0);
    expect(idxDec05Ambig).toBeGreaterThan(idxDec06);
    expect(idxDec01).toBeGreaterThan(idxDec05Ambig);
    expect(idxUntimed).toBeGreaterThan(idxDec01);
  });

  it('T-B211-F2-01 — rebuildVariantWeightsFromHistory annulla lastUsedWeightKg/lastUsedReps/lastTrainedDate su tutte le ambiguità non ordinabili e non usa stale existing.lastUsed*', () => {
    const tSame = new Date(2026, 11, 5, 18, 0, 0, 0).getTime();
    const tSameDayAfternoon = new Date(2026, 11, 4, 16, 0, 0, 0).getTime();
    const tSameManualSession = new Date(2026, 11, 3, 19, 0, 0, 0).getTime();

    // 1. Sessione date-only vs sessione instant stesso giorno discordanti + existing stale da sessione eliminata
    const sDateOnly = makeSession({
      id: 'sess_date_only',
      date: '2026-12-04',
      startTime: undefined as unknown as number,
      endTime: undefined,
      exerciseLogs: [
        withS1Snapshot({
          variantId: 'back_squat',
          variantName: 'Back squat',
          isFondamentale: true,
          sets: makeCompletedSets(1, 140, 5)
        })
      ]
    });
    const sInstantSameDay = makeSession({
      id: 'sess_instant_same_day',
      date: new Date(tSameDayAfternoon).toISOString(),
      startTime: tSameDayAfternoon - 1800000,
      endTime: tSameDayAfternoon,
      exerciseLogs: [
        withS1Snapshot({
          variantId: 'back_squat',
          variantName: 'Back squat',
          isFondamentale: true,
          sets: makeCompletedSets(1, 120, 8)
        })
      ]
    });

    // 2. Due sessioni distinte allo stesso timestamp con pesi discordanti
    const sSameA = makeSession({
      id: 'sess_a',
      date: new Date(tSame).toISOString(),
      startTime: tSame - 1800000,
      endTime: tSame,
      exerciseLogs: [
        withS1Snapshot({
          variantId: 'panca_piana',
          variantName: 'Panca piana bilanciere',
          isFondamentale: true,
          sets: makeCompletedSets(1, 90, 5)
        })
      ]
    });
    const sSameB = makeSession({
      id: 'sess_b',
      date: new Date(tSame).toISOString(),
      startTime: tSame - 1800000,
      endTime: tSame,
      exerciseLogs: [
        withS1Snapshot({
          variantId: 'panca_piana',
          variantName: 'Panca piana bilanciere',
          isFondamentale: true,
          sets: makeCompletedSets(1, 100, 3)
        })
      ]
    });

    // 3. Session + Manual allo stesso timestamp con valori discordanti
    const sTieManual = makeSession({
      id: 'sess_tie_man',
      date: new Date(tSameManualSession).toISOString(),
      startTime: tSameManualSession - 1800000,
      endTime: tSameManualSession,
      exerciseLogs: [
        withS1Snapshot({
          variantId: 'curl_bilanciere',
          variantName: 'Curl bilanciere',
          isFondamentale: false,
          sets: makeCompletedSets(1, 35, 10)
        })
      ]
    });

    const existingVariantWeights: Record<string, ExerciseVariantStats> = {
      back_squat: {
        variantId: 'back_squat',
        variantName: 'Back squat',
        maxWeightKg: 999,
        lastUsedWeightKg: 999,
        lastUsedReps: 99,
        lastTrainedDate: '2026-11-11',
        progressionStreak: 0,
        history: [
          {
            date: '2026-11-11',
            source: 'session',
            sessionId: 'sess_eliminata',
            sets: [{ weight: 999, reps: 99, completed: true }],
            maxWeight: 999,
            volumeKg: 98901
          }
        ]
      },
      // 4. Due manual allo stesso timestamp discordanti
      military_press: {
        variantId: 'military_press',
        variantName: 'Military press',
        maxWeightKg: 65,
        lastUsedWeightKg: 65,
        lastUsedReps: 5,
        lastTrainedDate: new Date(tSame).toISOString(),
        progressionStreak: 0,
        history: [
          makeManualEntry({
            variantId: 'military_press',
            weight: 55,
            reps: 8,
            date: new Date(tSame).toISOString(),
            timestampMs: tSame
          }),
          makeManualEntry({
            variantId: 'military_press',
            weight: 65,
            reps: 5,
            date: new Date(tSame).toISOString(),
            timestampMs: tSame
          })
        ]
      },
      curl_bilanciere: {
        variantId: 'curl_bilanciere',
        variantName: 'Curl bilanciere',
        maxWeightKg: 40,
        lastUsedWeightKg: 40,
        lastUsedReps: 8,
        lastTrainedDate: new Date(tSameManualSession).toISOString(),
        progressionStreak: 0,
        history: [
          makeManualEntry({
            variantId: 'curl_bilanciere',
            weight: 40,
            reps: 8,
            date: new Date(tSameManualSession).toISOString(),
            timestampMs: tSameManualSession
          })
        ]
      },
      // 5. Untimed discordanti con prsResetAt = null
      alzate_laterali: {
        variantId: 'alzate_laterali',
        variantName: 'Alzate laterali con manubri',
        maxWeightKg: 14,
        lastUsedWeightKg: 14,
        lastUsedReps: 10,
        lastTrainedDate: 'legacy-1',
        progressionStreak: 0,
        history: [
          makeLegacyEntry({ variantId: 'alzate_laterali', weight: 10, reps: 12, date: 'legacy-1' }),
          makeLegacyEntry({ variantId: 'alzate_laterali', weight: 14, reps: 10, date: 'legacy-2' })
        ]
      }
    };

    const rebuilt = rebuildVariantWeightsFromHistory({
      sessionLogs: [sDateOnly, sInstantSameDay, sSameA, sSameB, sTieManual],
      existingVariantWeights,
      variants: INITIAL_EXERCISE_VARIANTS,
      userProfile: PROFILE,
      prsResetAt: null
    });

    // Tutti gli ambigui hanno lastUsedWeightKg=null, lastUsedReps=null, lastTrainedDate=''
    for (const vid of ['back_squat', 'panca_piana', 'military_press', 'curl_bilanciere', 'alzate_laterali']) {
      expect(rebuilt[vid].lastUsedWeightKg).toBeNull();
      expect(rebuilt[vid].lastUsedReps).toBeNull();
      expect(rebuilt[vid].lastTrainedDate).toBe('');
      expect(typeof rebuilt[vid].lastTrainedDate).toBe('string');
      expect(rebuilt[vid].history.length).toBe(2);
    }

    // maxWeightKg reale rimane intatto (PR storico), ma stale 999 di sessione eliminata non sopravvive
    expect(rebuilt.back_squat.maxWeightKg).toBe(140);
    expect(rebuilt.panca_piana.maxWeightKg).toBe(100);
    expect(rebuilt.military_press.maxWeightKg).toBe(65);
    expect(rebuilt.curl_bilanciere.maxWeightKg).toBe(40);
    expect(rebuilt.alzate_laterali.maxWeightKg).toBe(14);
  });

  it('T-B211-F2-02 — rebuildVariantWeightsFromHistory gestisce correttamente concordanti (shared_value), untimed concordanti, multi-block nella stessa sessione (blockIndex) e permutazioni', () => {
    const tDay = new Date(2026, 11, 5, 17, 0, 0, 0).getTime();
    const tMultiBlock = new Date(2026, 11, 6, 11, 0, 0, 0).getTime();

    // Shared value: date-only + instant nello stesso giorno con identico peso e reps (24 kg x 10, kg_lato)
    const sSharedInstant = makeSession({
      id: 'sess_shared_inst',
      date: new Date(tDay).toISOString(),
      startTime: tDay - 1800000,
      endTime: tDay,
      exerciseLogs: [
        withS1Snapshot({
          variantId: 'panca_manubri',
          variantName: 'Panca piana con manubri',
          isFondamentale: true,
          sets: makeCompletedSets(2, 24, 10)
        })
      ]
    });
    const sSharedDateOnly = makeSession({
      id: 'sess_shared_date',
      date: '2026-12-05',
      startTime: undefined as unknown as number,
      endTime: undefined,
      exerciseLogs: [
        withS1Snapshot({
          variantId: 'panca_manubri',
          variantName: 'Panca piana con manubri',
          isFondamentale: true,
          sets: makeCompletedSets(2, 24, 10)
        })
      ]
    });

    // Multi-block nella stessa seduta: blockIndex 0 (100x5) seguito da blockIndex 1 (120x3) -> tie_broken vince 120x3
    const sMultiBlock = makeSession({
      id: 'sess_multi_block',
      date: new Date(tMultiBlock).toISOString(),
      startTime: tMultiBlock - 1800000,
      endTime: tMultiBlock,
      exerciseLogs: [
        withS1Snapshot({
          variantId: 'stacco_rumeno_bilanciere',
          variantName: 'Stacco da terra rumeno (RDL bilanciere)',
          isFondamentale: true,
          sets: makeCompletedSets(1, 100, 5)
        }),
        withS1Snapshot({
          variantId: 'stacco_rumeno_bilanciere',
          variantName: 'Stacco da terra rumeno (RDL bilanciere)',
          isFondamentale: true,
          sets: makeCompletedSets(1, 120, 3)
        })
      ]
    });

    const existingVariantWeights: Record<string, ExerciseVariantStats> = {
      // Untimed concordanti con prsResetAt = null -> preserva metrica condivisa
      rematore_panca_tbar: {
        variantId: 'rematore_panca_tbar',
        variantName: 'Rematore (petto poggiato o T-bar)',
        maxWeightKg: 70,
        lastUsedWeightKg: 70,
        lastUsedReps: 8,
        lastTrainedDate: 'vecchia-data-1',
        progressionStreak: 0,
        history: [
          makeLegacyEntry({ variantId: 'rematore_panca_tbar', weight: 70, reps: 8, date: 'vecchia-data-1' }),
          makeLegacyEntry({ variantId: 'rematore_panca_tbar', weight: 70, reps: 8, date: 'vecchia-data-2' })
        ]
      }
    };

    const sessionListOrderA = [sSharedInstant, sSharedDateOnly, sMultiBlock];
    const sessionListOrderB = [sMultiBlock, sSharedDateOnly, sSharedInstant];

    const rebuiltA = rebuildVariantWeightsFromHistory({
      sessionLogs: sessionListOrderA,
      existingVariantWeights,
      variants: INITIAL_EXERCISE_VARIANTS,
      userProfile: PROFILE,
      prsResetAt: null
    });
    const rebuiltB = rebuildVariantWeightsFromHistory({
      sessionLogs: sessionListOrderB,
      existingVariantWeights: {
        rematore_panca_tbar: {
          ...existingVariantWeights.rematore_panca_tbar,
          history: [...existingVariantWeights.rematore_panca_tbar.history].reverse()
        }
      },
      variants: INITIAL_EXERCISE_VARIANTS,
      userProfile: PROFILE,
      prsResetAt: null
    });

    // Shared value concordante mantiene ultimo peso/reps e usa data giorno canonica '2026-12-05' (senza promuovere orario instant)
    expect(rebuiltA.panca_manubri.lastUsedWeightKg).toBe(24);
    expect(rebuiltA.panca_manubri.lastUsedReps).toBe(10);
    expect(rebuiltA.panca_manubri.lastTrainedDate).toBe('2026-12-05');
    // Verifica assenza timestampMs sintetico sull'entry date-only ricostruita e preservazione kg_lato S1
    const dateOnlyOut = rebuiltA.panca_manubri.history.find(h => h.sessionId === 'sess_shared_date')!;
    expect(dateOnlyOut.timestampMs).toBeUndefined();
    const volShared = resolveHistoryEntryVolumePresentation({
      entry: dateOnlyOut,
      variantId: 'panca_manubri',
      sessionLogs: sessionListOrderA
    });
    expect(volShared.verifiedVolumeKgPerSide).toBe(480);
    expect(volShared.verifiedVolumeKg).toBeNull();

    // Multi-block stessa seduta risolve il blocco finale (120 x 3)
    expect(rebuiltA.stacco_rumeno_bilanciere.lastUsedWeightKg).toBe(120);
    expect(rebuiltA.stacco_rumeno_bilanciere.lastUsedReps).toBe(3);
    expect(
      getLatestCompletedWeightFromSessions(
        sessionListOrderB,
        'stacco_rumeno_bilanciere',
        'Stacco da terra rumeno (RDL bilanciere)',
        null,
        INITIAL_EXERCISE_VARIANTS
      )
    ).toEqual({ found: true, weight: 120 });

    // Volume S1 multi-block preservato (100*5 + 120*3 = 860 kg)
    const volMulti = resolveHistoryEntryVolumePresentation({
      entry: rebuiltA.stacco_rumeno_bilanciere.history[0],
      variantId: 'stacco_rumeno_bilanciere',
      sessionLogs: sessionListOrderA
    });
    expect(volMulti.verifiedVolumeKg).toBe(860);

    // Untimed concordanti mantiene 70 x 8
    expect(rebuiltA.rematore_panca_tbar.lastUsedWeightKg).toBe(70);
    expect(rebuiltA.rematore_panca_tbar.lastUsedReps).toBe(8);

    // Permutazione strettamente identica su storia e aggregati
    expect(rebuiltA).toEqual(rebuiltB);
  });

  it('T-B211-F2-03 — Round-trip import/export backup con aggregati ambigui (lastUsedWeightKg: null, lastTrainedDate: "") supera la validazione backupService', () => {
    const tTie = new Date(2026, 11, 5, 18, 0, 0, 0).getTime();
    const sA = makeSession({
      id: 'sess_backup_a',
      date: new Date(tTie).toISOString(),
      startTime: tTie - 1800000,
      endTime: tTie,
      exerciseLogs: [
        withS1Snapshot({
          variantId: 'back_squat',
          variantName: 'Back squat',
          isFondamentale: true,
          sets: makeCompletedSets(1, 130, 5)
        })
      ]
    });
    const sB = makeSession({
      id: 'sess_backup_b',
      date: new Date(tTie).toISOString(),
      startTime: tTie - 1800000,
      endTime: tTie,
      exerciseLogs: [
        withS1Snapshot({
          variantId: 'back_squat',
          variantName: 'Back squat',
          isFondamentale: true,
          sets: makeCompletedSets(1, 150, 3)
        })
      ]
    });

    const rebuilt = rebuildVariantWeightsFromHistory({
      sessionLogs: [sA, sB],
      existingVariantWeights: {},
      variants: INITIAL_EXERCISE_VARIANTS,
      userProfile: PROFILE,
      prsResetAt: null
    });

    expect(rebuilt.back_squat.lastUsedWeightKg).toBeNull();
    expect(rebuilt.back_squat.lastUsedReps).toBeNull();
    expect(rebuilt.back_squat.lastTrainedDate).toBe('');

    window.localStorage.setItem(STORAGE_KEYS.SESSION_LOGS, JSON.stringify([sA, sB]));
    window.localStorage.setItem(STORAGE_KEYS.VARIANT_WEIGHTS, JSON.stringify(rebuilt));

    let ctxApi: ReturnType<typeof useWorkout> | null = null;
    const Probe: React.FC = () => {
      ctxApi = useWorkout();
      return null;
    };
    renderWithProviders(<Probe />);

    const exportedJson = ctxApi!.exportUserData();
    expect(exportedJson.length).toBeGreaterThan(20);

    window.localStorage.clear();
    let importedOk = false;
    act(() => {
      importedOk = ctxApi!.importUserData(exportedJson);
    });
    expect(importedOk).toBe(true);
    expect(ctxApi!.variantWeights.back_squat.lastUsedWeightKg).toBeNull();
    expect(ctxApi!.variantWeights.back_squat.lastUsedReps).toBeNull();
    expect(ctxApi!.variantWeights.back_squat.lastTrainedDate).toBe('');
    expect(ctxApi!.variantWeights.back_squat.maxWeightKg).toBe(150);
  });
});
