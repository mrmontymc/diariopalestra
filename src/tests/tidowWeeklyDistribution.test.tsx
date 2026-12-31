// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import App from '../App';
import { WorkoutProvider, useWorkout } from '../context/WorkoutContext';
import { ThemeProvider } from '../context/ThemeContext';
import { HeartRateProvider } from '../context/HeartRateContext';
import { ToastProvider } from '../context/ToastContext';
import { TabUiStateProvider } from '../context/TabUiStateContext';
import { ProgressionModal } from '../components/ProgressionModal';
import {
  PROGRESSION_PROGRAMS,
  TIDOW_THIRD_DAY_LIGHTEN_PERCENT_POINTS,
  assertValidPrescriptionPercent,
  calculatePrescribedWeight,
  expandDayPrescriptionToSets,
  formatBlocksCompact,
  formatBlocksWithKg,
  getDayPrescription,
  getProgressionProgramById,
  getWeekPrescription,
  resolveEffectiveDayPrescription,
  shiftPrescriptionPercent
} from '../data/progressionPrograms';
import {
  BACKUP_SCHEMA_VERSION,
  createBackupExport,
  validateAndParseBackup,
  type IronTrackBackupData
} from '../utils/backupService';
import { reconcileActiveProgressionAfterSessionDelete } from '../utils/weightStats';
import { STORAGE_KEYS } from '../utils/storagePersistence';
import type {
  ActiveProgressionPlan,
  ProgressionLiftGoal,
  TidowWeeklyDistribution
} from '../types/workout';

const sampleLift: ProgressionLiftGoal = {
  variantId: 'back_squat',
  variantName: 'Back squat',
  current1RM: 100,
  target1RM: 122,
  stepKg: 2.5,
  roundingMode: 'auto'
};

function totalSetsAndReps(blocks: Array<{ sets: number; reps: number }>) {
  return {
    sets: blocks.reduce((sum, b) => sum + b.sets, 0),
    reps: blocks.reduce((sum, b) => sum + b.sets * b.reps, 0)
  };
}

function makeBackupBase(activeProgression: ActiveProgressionPlan | null): IronTrackBackupData {
  return {
    routines: [],
    variants: [],
    variantWeights: {},
    sessionLogs: [],
    activeSession: null,
    userProfile: {
      gender: 'uomo',
      weightKg: 78,
      heightCm: 178,
      age: 30
    },
    preferences: {
      uiTheme: 'apple3d',
      playedVolleyballFriday: false,
      prsResetAt: null
    },
    progressions: {
      activeProgression
    }
  };
}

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

describe('TIDOW-2 — Prescrizioni settimane 6–10 e invarianza cataloghi', () => {
  const tidow = getProgressionProgramById('tidow_distribuito');

  it('aggiorna esattamente days[0].blocks delle settimane 6–10 e i totali serie/ripetizioni', () => {
    const w6 = getWeekPrescription(tidow, 6);
    expect(w6.days[0].blocks).toEqual([
      { percent: 83, reps: 3, sets: 3, label: 'Blocco 83%' },
      { percent: 87, reps: 2, sets: 5, label: 'Blocco 87%' }
    ]);
    expect(totalSetsAndReps(w6.days[0].blocks)).toEqual({ sets: 8, reps: 19 });
    expect(`${w6.methodTag} ${w6.phase} ${w6.coachingNote} ${w6.days[0].focus}`).not.toMatch(/72%|Carico Fisso/i);

    const w7 = getWeekPrescription(tidow, 7);
    expect(w7.days[0].blocks).toEqual([
      { percent: 75, reps: 5, sets: 1, label: 'Salita 75%' },
      { percent: 80, reps: 4, sets: 1, label: 'Salita 80%' },
      { percent: 83, reps: 3, sets: 1, label: 'Apice 83%' },
      { percent: 80, reps: 4, sets: 1, label: 'Discesa 80%' },
      { percent: 75, reps: 5, sets: 1, label: 'Chiusura 75%' }
    ]);
    expect(totalSetsAndReps(w7.days[0].blocks)).toEqual({ sets: 5, reps: 21 });
    expect(`${w7.methodTag} ${w7.phase} ${w7.coachingNote} ${w7.days[0].focus}`).not.toMatch(/78%|Carico Fisso/i);

    const w8 = getWeekPrescription(tidow, 8);
    expect(w8.days[0].blocks).toEqual([
      { percent: 80, reps: 3, sets: 1, label: 'Avvicinamento 80%' },
      { percent: 87, reps: 3, sets: 5, label: 'Blocco 87%' },
      { percent: 83, reps: 3, sets: 1, label: 'Back-off 83%' }
    ]);
    expect(totalSetsAndReps(w8.days[0].blocks)).toEqual({ sets: 7, reps: 21 });
    expect(`${w8.methodTag} ${w8.phase} ${w8.coachingNote} ${w8.days[0].focus}`).not.toMatch(/90%/i);

    const w9 = getWeekPrescription(tidow, 9);
    const w10 = getWeekPrescription(tidow, 10);
    const expectedPeakSequence = [
      { percent: 87, reps: 2, sets: 1, label: 'Avvicinamento 87%' },
      { percent: 90, reps: 1, sets: 2, label: 'Singole 90%' },
      { percent: 92, reps: 1, sets: 1, label: 'Singola 92%' },
      { percent: 90, reps: 1, sets: 1, label: 'Singola 90%' },
      { percent: 92, reps: 1, sets: 1, label: 'Singola 92%' },
      { percent: 87, reps: 2, sets: 1, label: 'Chiusura 87%' }
    ];
    expect(w9.days[0].blocks).toEqual(expectedPeakSequence);
    expect(w10.days[0].blocks).toEqual(expectedPeakSequence);
    expect(w9.days[0].blocks).toEqual(w10.days[0].blocks);
    expect(totalSetsAndReps(w9.days[0].blocks)).toEqual({ sets: 7, reps: 9 });
    expect(totalSetsAndReps(w10.days[0].blocks)).toEqual({ sets: 7, reps: 9 });
    expect(w10.weekNumber).toBe(10);
    expect(w10.title).toBe('Decima settimana');
    expect(`${w10.methodTag} ${w10.phase} ${w10.coachingNote} ${w10.days[0].focus}`).not.toMatch(/93%/i);
  });

  it('mantiene invariate le settimane Tidow 1–5, 11–12, i giorni legacy 2 e 3 di W6–W10 e i programmi DUP/Lineare', () => {
    expect(getWeekPrescription(tidow, 1).days[0].blocks).toEqual([
      { percent: 63, reps: 10, sets: 5, label: 'Carico fisso' }
    ]);
    expect(getWeekPrescription(tidow, 5).days[0].blocks).toEqual([
      { percent: 83, reps: 3, sets: 3, label: 'Blocco 83%' },
      { percent: 87, reps: 2, sets: 3, label: 'Blocco 87%' },
      { percent: 80, reps: 4, sets: 2, label: 'Back-off 80%' }
    ]);
    expect(getWeekPrescription(tidow, 11).days[0].blocks).toEqual([
      { percent: 80, reps: 3, sets: 2, label: 'Attivazione' },
      { percent: 85, reps: 2, sets: 2, label: 'Richiamo' },
      { percent: 90, reps: 1, sets: 2, label: 'Singole brillanti' }
    ]);
    expect(getWeekPrescription(tidow, 12).days[0].blocks[4]).toEqual({
      percent: 100,
      reps: 1,
      sets: 1,
      label: 'Test Obiettivo'
    });

    // Giorni 2 e 3 legacy delle settimane 6–10 preservati
    expect(getWeekPrescription(tidow, 6).days[1].blocks).toEqual([
      { percent: 68, reps: 6, sets: 4, label: 'Tecnica' }
    ]);
    expect(getWeekPrescription(tidow, 6).days[2].blocks).toEqual([
      { percent: 72, reps: 4, sets: 4, label: 'Dinamico' }
    ]);
    expect(getWeekPrescription(tidow, 10).days[1].blocks).toEqual([
      { percent: 80, reps: 2, sets: 4, label: 'Tecnica' }
    ]);
    expect(getWeekPrescription(tidow, 10).days[2].blocks).toEqual([
      { percent: 75, reps: 2, sets: 4, label: 'Attivazione' }
    ]);

    // DUP e Lineare invariati
    const dup = PROGRESSION_PROGRAMS.find(p => p.id === 'dup_ondulata')!;
    const lineare = PROGRESSION_PROGRAMS.find(p => p.id === 'lineare_forza')!;
    expect(dup.totalWeeks).toBe(6);
    expect(dup.weeks[0].days.map(d => d.label)).toEqual([
      'Giorno Volume',
      'Giorno Potenza',
      'Giorno Forza'
    ]);
    expect(lineare.totalWeeks).toBe(8);
    expect(lineare.weeks[2].days[0].blocks).toEqual([
      { percent: 79, reps: 5, sets: 5, label: '5×5' }
    ]);
  });
});

describe('TIDOW-2 — Resolver centralizzato, validazione percentuali e calcolo kg', () => {
  const tidow = getProgressionProgramById('tidow_distribuito');
  const dup = getProgressionProgramById('dup_ondulata');
  const w6 = getWeekPrescription(tidow, 6);
  const w12 = getWeekPrescription(tidow, 12);

  it('risolve la modalità uniform con 1, 2 e 3 sedute identiche senza mutare la sorgente', () => {
    const beforeSnapshot = JSON.stringify(w6);

    for (const daysPerWeek of [1, 2, 3]) {
      for (let d = 1; d <= daysPerWeek; d++) {
        const resolved = resolveEffectiveDayPrescription(tidow, w6, d, daysPerWeek, 'uniform');
        expect(resolved.dayNumber).toBe(d);
        expect(resolved.label).toBe(`Seduta ${d}`);
        expect(resolved.restSec).toBe(w6.days[0].restSec);
        expect(resolved.blocks).toEqual(w6.days[0].blocks);
        expect(resolved.blocks).not.toBe(w6.days[0].blocks);
        expect(resolved.blocks[0]).not.toBe(w6.days[0].blocks[0]);
      }
    }

    // Mutare la copia restituita non muta la definizione sorgente
    const copy = resolveEffectiveDayPrescription(tidow, w6, 1, 2, 'uniform');
    copy.blocks[0].percent = 1;
    expect(JSON.stringify(w6)).toBe(beforeSnapshot);
  });

  it('risolve two_same_third_light: identiche con 1–2 sedute; G3 -5 pp assoluti con 3 sedute (inclusa Sett. 12)', () => {
    expect(TIDOW_THIRD_DAY_LIGHTEN_PERCENT_POINTS).toBe(5);

    // 1 seduta: solo Seduta 1 base
    const oneDay = resolveEffectiveDayPrescription(tidow, w6, 1, 1, 'two_same_third_light');
    expect(oneDay.label).toBe('Seduta 1');
    expect(oneDay.blocks).toEqual(w6.days[0].blocks);

    // 2 sedute: entrambe identiche
    const twoD1 = resolveEffectiveDayPrescription(tidow, w6, 1, 2, 'two_same_third_light');
    const twoD2 = resolveEffectiveDayPrescription(tidow, w6, 2, 2, 'two_same_third_light');
    expect(twoD1.blocks).toEqual(w6.days[0].blocks);
    expect(twoD2.blocks).toEqual(w6.days[0].blocks);
    expect(twoD2.label).toBe('Seduta 2');

    // 3 sedute: G1/G2 identiche, G3 riduce ogni percentuale di 5 punti percentuali assoluti
    const threeD1 = resolveEffectiveDayPrescription(tidow, w6, 1, 3, 'two_same_third_light');
    const threeD2 = resolveEffectiveDayPrescription(tidow, w6, 2, 3, 'two_same_third_light');
    const threeD3 = resolveEffectiveDayPrescription(tidow, w6, 3, 3, 'two_same_third_light');
    expect(threeD1.blocks).toEqual(w6.days[0].blocks);
    expect(threeD2.blocks).toEqual(w6.days[0].blocks);
    expect(threeD3.label).toBe('Seduta 3 — Alleggerita');
    expect(threeD3.restSec).toBe(w6.days[0].restSec);
    expect(threeD3.blocks).toEqual([
      { percent: 78, reps: 3, sets: 3, label: 'Blocco 83%' },
      { percent: 82, reps: 2, sets: 5, label: 'Blocco 87%' } // 87 - 5 = 82 (non 82.65)
    ]);

    // Settimana 12 senza eccezioni: 100% -> 95% in G3
    const w12g3 = resolveEffectiveDayPrescription(tidow, w12, 3, 3, 'two_same_third_light');
    expect(w12g3.blocks.map(b => b.percent)).toEqual([65, 75, 83, 89, 95]);
    // Verifica che il 95% di G3 non attivi il bypass target1RM del 100%
    const testLift: ProgressionLiftGoal = {
      variantId: 'back_squat',
      variantName: 'Back squat',
      current1RM: 100,
      target1RM: 120.3,
      stepKg: 1,
      roundingMode: 'manual'
    };
    expect(calculatePrescribedWeight(testLift, 100, 12, 12)).toBe(120.3);
    expect(calculatePrescribedWeight(testLift, w12g3.blocks[4].percent, 12, 12)).toBe(114);
  });

  it('mantiene il fallback legacy esatto quando weeklyDistribution è undefined o il programma non è Tidow', () => {
    expect(resolveEffectiveDayPrescription(tidow, w6, 2, 3, undefined)).toBe(getDayPrescription(w6, 2));
    expect(resolveEffectiveDayPrescription(tidow, w6, 3, 3, undefined)).toBe(getDayPrescription(w6, 3));
    expect(resolveEffectiveDayPrescription(dup, dup.weeks[0], 2, 3, 'two_same_third_light')).toBe(
      getDayPrescription(dup.weeks[0], 2)
    );
    // TIDOW-2-R1: programmi non-Tidow e piani Tidow legacy non subiscono le nuove restrizioni su daysPerWeek
    expect(resolveEffectiveDayPrescription(dup, dup.weeks[0], 2, 4, 'two_same_third_light')).toBe(
      getDayPrescription(dup.weeks[0], 2)
    );
    expect(resolveEffectiveDayPrescription(tidow, w6, 2, 2.5, undefined)).toBe(
      getDayPrescription(w6, 2)
    );
  });

  it('applica la riduzione di 5 pp prima della conversione in kg e dell’arrotondamento', () => {
    const lift100: ProgressionLiftGoal = {
      variantId: 'back_squat',
      variantName: 'Back squat',
      current1RM: 100,
      target1RM: 100,
      stepKg: 1,
      roundingMode: 'manual'
    };
    // 80% - 5 pp = 75% => 75 kg (mentre -5% relativo sarebbe 76% => 76 kg)
    expect(calculatePrescribedWeight(lift100, shiftPrescriptionPercent(80, -5), 1, 12)).toBe(75);

    const lift110Manual25: ProgressionLiftGoal = {
      variantId: 'back_squat',
      variantName: 'Back squat',
      current1RM: 110,
      target1RM: 110,
      stepKg: 2.5,
      roundingMode: 'manual'
    };
    // 87% -> 82%: 110 * 0.82 = 90.2 -> arrotondato a step 2.5 => 90 kg
    const g3w6 = resolveEffectiveDayPrescription(tidow, w6, 3, 3, 'two_same_third_light');
    expect(calculatePrescribedWeight(lift110Manual25, g3w6.blocks[1].percent, 1, 12)).toBe(90);
    expect(formatBlocksWithKg(g3w6.blocks, lift110Manual25, 1, 12)).toContain('90kg (2×5)');

    const sets = expandDayPrescriptionToSets(g3w6, sampleLift, 6, 12);
    expect(sets).toHaveLength(8);
    expect(sets[0].targetPercent).toBe(78);
    expect(sets[3].targetPercent).toBe(82);
  });

  it('rifiuta esplicitamente percentuali negative, zero, non finite, non numeriche e risultati <= 0 senza clamp silenziosi', () => {
    for (const bad of [0, -1, -5, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, '80' as unknown as number]) {
      expect(() => assertValidPrescriptionPercent(bad)).toThrow(RangeError);
      expect(() => calculatePrescribedWeight(sampleLift, bad, 1, 12)).toThrow(RangeError);
    }

    expect(() => shiftPrescriptionPercent(5, -5)).toThrow(RangeError);
    expect(() => shiftPrescriptionPercent(3, -5)).toThrow(RangeError);
    expect(() => shiftPrescriptionPercent(80, Number.NaN)).toThrow(RangeError);

    // Anche nel resolver con blocco sorgente troppo basso per -5 pp
    const lowPercentWeek = {
      ...w6,
      days: [
        {
          ...w6.days[0],
          blocks: [{ percent: 4, reps: 5, sets: 1, label: 'Test' }]
        }
      ]
    };
    expect(() =>
      resolveEffectiveDayPrescription(tidow, lowPercentWeek, 3, 3, 'two_same_third_light')
    ).toThrow(RangeError);

    // Parametri non validi sul resolver per Tidow con weeklyDistribution esplicita
    expect(() => resolveEffectiveDayPrescription(tidow, w6, 3, 2, 'two_same_third_light')).toThrow(RangeError);
    expect(() => resolveEffectiveDayPrescription(tidow, w6, 1, 2.5, 'uniform')).toThrow(RangeError);
    expect(() =>
      resolveEffectiveDayPrescription(tidow, w6, 1, 2.5, 'two_same_third_light')
    ).toThrow(RangeError);
    expect(() => resolveEffectiveDayPrescription(tidow, w6, 1, 4, 'uniform')).toThrow(RangeError);
    expect(() =>
      resolveEffectiveDayPrescription(tidow, w6, 1, 3, 'invalid' as TidowWeeklyDistribution)
    ).toThrow(RangeError);
  });
});

describe('TIDOW-2 — Integrazione WorkoutContext, ProgressionModal, Home e riconciliazione', () => {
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
    localStorage.clear();
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('salva weeklyDistribution solo su Tidow, mantiene targetPercent coerenti e avanza correttamente con 1, 2 e 3 sedute', () => {
    let ctx!: ReturnType<typeof useWorkout>;
    const Probe = () => {
      ctx = useWorkout();
      return null;
    };

    renderWithProviders(<Probe />);

    // DUP e Lineare non devono mai ricevere weeklyDistribution
    act(() => {
      ctx.startProgressionPlan({
        approachId: 'dup_ondulata',
        daysPerWeek: 3,
        weeklyDistribution: 'two_same_third_light',
        lifts: [sampleLift]
      });
    });
    expect(ctx.activeProgression?.approachId).toBe('dup_ondulata');
    expect('weeklyDistribution' in (ctx.activeProgression || {})).toBe(false);

    act(() => {
      ctx.startProgressionPlan({
        approachId: 'lineare_forza',
        daysPerWeek: 2,
        weeklyDistribution: 'uniform',
        lifts: [sampleLift]
      });
    });
    expect(ctx.activeProgression?.approachId).toBe('lineare_forza');
    expect('weeklyDistribution' in (ctx.activeProgression || {})).toBe(false);

    // Piano Tidow two_same_third_light con 3 sedute
    act(() => {
      ctx.startProgressionPlan({
        approachId: 'tidow_distribuito',
        daysPerWeek: 3,
        durationWeeks: 12,
        weeklyDistribution: 'two_same_third_light',
        lifts: [sampleLift]
      });
    });
    expect(ctx.activeProgression?.weeklyDistribution).toBe('two_same_third_light');

    // Avvia Sett. 6 G1, G2 e G3 e verifica targetPercent + meta
    act(() => ctx.startProgressionSession(6, 1));
    expect(ctx.activeSession?.progressionMeta?.weeklyDistribution).toBe('two_same_third_light');
    expect(ctx.activeSession?.progressionMeta?.dayLabel).toBe('Seduta 1');
    expect(ctx.activeSession?.exerciseLogs[0].sets.map(s => s.targetPercent)).toEqual([
      83, 83, 83, 87, 87, 87, 87, 87
    ]);

    act(() => ctx.startProgressionSession(6, 2));
    expect(ctx.activeSession?.progressionMeta?.dayLabel).toBe('Seduta 2');
    expect(ctx.activeSession?.exerciseLogs[0].sets.map(s => s.targetPercent)).toEqual([
      83, 83, 83, 87, 87, 87, 87, 87
    ]);

    act(() => ctx.startProgressionSession(6, 3));
    expect(ctx.activeSession?.progressionMeta?.dayLabel).toBe('Seduta 3 — Alleggerita');
    expect(ctx.activeSession?.exerciseLogs[0].sets.map(s => s.targetPercent)).toEqual([
      78, 78, 78, 82, 82, 82, 82, 82
    ]);

    // Riconciliazione dopo cancellazione seduta conserva weeklyDistribution
    const planWithSession: ActiveProgressionPlan = {
      ...ctx.activeProgression!,
      currentWeek: 6,
      currentDayInWeek: 2,
      completedSessions: [
        {
          sessionId: 'sess_del_1',
          date: '2026-12-30T10:00:00.000Z',
          weekNumber: 6,
          dayInWeek: 1,
          adherencePct: 100,
          liftsSummary: []
        }
      ]
    };
    const reconciled = reconcileActiveProgressionAfterSessionDelete(planWithSession, 'sess_del_1');
    expect(reconciled?.weeklyDistribution).toBe('two_same_third_light');
    expect(reconciled?.currentWeek).toBe(1);
    expect(reconciled?.currentDayInWeek).toBe(1);
  });

  it('mantiene coerenti Home, anteprima setup, calendario overview, isolamento locale e riavvio piano nuovo/legacy', () => {
    const legacyPlan: ActiveProgressionPlan = {
      id: 'prog_legacy_1',
      approachId: 'tidow_distribuito',
      approachName: 'Metodo Distribuito (Tidow)',
      startedAt: '2026-10-01T09:00:00.000Z',
      totalWeeks: 12,
      daysPerWeek: 3,
      currentWeek: 6,
      currentDayInWeek: 3,
      status: 'active',
      lifts: [sampleLift],
      completedSessions: []
    };

    localStorage.setItem(STORAGE_KEYS.ACTIVE_PROGRESSION, JSON.stringify(legacyPlan));

    const { unmount } = render(<App />);
    // In Home un piano legacy (senza weeklyDistribution) mostra ancora G3 storico (72% 4×4)
    expect(screen.getByText(/Richiamo Dinamico/i)).toBeInTheDocument();
    expect(screen.getByText(formatBlocksCompact([{ percent: 72, reps: 4, sets: 4 }]))).toBeInTheDocument();
    unmount();

    // Piano nuovo two_same_third_light su Sett. 6 G3 -> Home mostra esattamente G3 alleggerita (78% 3×3 · 82% 2×5)
    const activeLightPlan: ActiveProgressionPlan = {
      ...legacyPlan,
      id: 'prog_light_1',
      weeklyDistribution: 'two_same_third_light'
    };
    localStorage.setItem(STORAGE_KEYS.ACTIVE_PROGRESSION, JSON.stringify(activeLightPlan));

    const appRender = render(<App />);
    expect(screen.getByText(/Seduta 3 — Alleggerita/i)).toBeInTheDocument();
    expect(screen.getByText('78% 3×3 · 82% 2×5')).toBeInTheDocument();
    appRender.unmount();

    // Verifica ProgressionModal: overview sola lettura, restart ripristina modalità, chiusura senza salvare non muta il piano
    let ctx!: ReturnType<typeof useWorkout>;
    const Probe = () => {
      ctx = useWorkout();
      return null;
    };

    const onClose = vi.fn();
    const overviewRender = renderWithProviders(
      <>
        <Probe />
        <ProgressionModal isOpen={true} mode="overview" onClose={onClose} />
      </>
    );

    expect(screen.getByText(/Sola lettura/i)).toBeInTheDocument();
    expect(screen.getByText(/2 uguali \+ 3ª alleggerita \(-5 pp\)/i)).toBeInTheDocument();

    // Passa al tab calendario e verifica presenza di Seduta 3 — Alleggerita
    fireEvent.click(screen.getByRole('button', { name: /Piano Sett\. 1–12/i }));
    expect(screen.getAllByText('Seduta 3 — Alleggerita').length).toBeGreaterThanOrEqual(1);
    overviewRender.unmount();

    // Riavvio del piano activeLightPlan: precompila two_same_third_light; cambiare selezione senza salvare non altera activeProgression
    const restartRender = renderWithProviders(
      <>
        <Probe />
        <ProgressionModal isOpen={true} mode="restart" onClose={onClose} />
      </>
    );

    const lightBtn = screen.getByRole('button', { name: /Due uguali \+ terza alleggerita/i });
    const uniformBtn = screen.getByRole('button', { name: /Sedute identiche/i });
    expect(lightBtn).toHaveAttribute('aria-pressed', 'true');
    expect(uniformBtn).toHaveAttribute('aria-pressed', 'false');
    // Nessuna etichetta fuorviante + Tecnico / + Dinamico su Tidow
    expect(screen.queryByText('+ Tecnico')).not.toBeInTheDocument();
    expect(screen.queryByText('+ Dinamico')).not.toBeInTheDocument();

    fireEvent.click(uniformBtn);
    expect(uniformBtn).toHaveAttribute('aria-pressed', 'true');
    // Chiude senza salvare: activeProgression resta invariato
    fireEvent.click(screen.getByRole('button', { name: 'Chiudi' }));
    expect(ctx.activeProgression?.weeklyDistribution).toBe('two_same_third_light');
    restartRender.unmount();

    // Riavvio di piano legacy: precompila uniform SOLO per il nuovo ciclo
    localStorage.setItem(STORAGE_KEYS.ACTIVE_PROGRESSION, JSON.stringify(legacyPlan));
    const legacyRestartRender = renderWithProviders(
      <>
        <Probe />
        <ProgressionModal isOpen={true} mode="restart" onClose={onClose} />
      </>
    );
    expect(screen.getByText(/Legacy → nuovo ciclo: identiche/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Sedute identiche/i })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    // Non altera il piano legacy finché non si conferma
    expect(ctx.activeProgression?.weeklyDistribution).toBeUndefined();
    legacyRestartRender.unmount();

    // Setup nuovo piano Tidow: default uniform pre-selezionato e modificabile
    localStorage.removeItem(STORAGE_KEYS.ACTIVE_PROGRESSION);
    const setupRender = renderWithProviders(
      <>
        <Probe />
        <ProgressionModal isOpen={true} mode="setup" onClose={onClose} />
      </>
    );
    const dialog = screen.getByRole('dialog', { name: 'Configura Progressione' });
    expect(within(dialog).getByRole('button', { name: /Sedute identiche/i })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    setupRender.unmount();
  });

  it('avanza correttamente currentDayInWeek e currentWeek con 1, 2 e 3 sedute fino al completamento', () => {
    let ctx!: ReturnType<typeof useWorkout>;
    const Probe = () => {
      ctx = useWorkout();
      return null;
    };

    renderWithProviders(<Probe />);

    for (const daysPerWeek of [1, 2, 3]) {
      act(() => {
        ctx.startProgressionPlan({
          approachId: 'tidow_distribuito',
          daysPerWeek,
          durationWeeks: 2,
          weeklyDistribution: daysPerWeek === 3 ? 'two_same_third_light' : 'uniform',
          lifts: [sampleLift]
        });
      });

      const totalSlots = 2 * daysPerWeek;
      for (let i = 0; i < totalSlots; i++) {
        act(() => ctx.startProgressionSession());
        act(() => ctx.finishWorkout());
      }

      expect(ctx.activeProgression?.status).toBe('completed');
      expect(ctx.activeProgression?.currentWeek).toBe(2);
      expect(ctx.activeProgression?.currentDayInWeek).toBe(daysPerWeek);
      expect(ctx.activeProgression?.completedSessions).toHaveLength(totalSlots);
    }
  });
});

describe('TIDOW-2 — Backup V2 e compatibilità legacy', () => {
  const backupFallbacks = {
    userProfile: { gender: 'uomo' as const, weightKg: 78, heightCm: 178, age: 30 },
    uiTheme: 'apple3d' as const,
    playedVolleyballFriday: false,
    prsResetAt: null
  };

  it('mantiene BACKUP_SCHEMA_VERSION === 2 ed esegue round-trip per uniform, two_same_third_light e legacy', () => {
    expect(BACKUP_SCHEMA_VERSION).toBe(2);

    const makePlan = (weeklyDistribution?: TidowWeeklyDistribution): ActiveProgressionPlan => ({
      id: 'prog_bk_1',
      approachId: 'tidow_distribuito',
      approachName: 'Metodo Distribuito (Tidow)',
      startedAt: '2026-12-01T09:00:00.000Z',
      totalWeeks: 12,
      daysPerWeek: 3,
      ...(weeklyDistribution !== undefined ? { weeklyDistribution } : {}),
      currentWeek: 1,
      currentDayInWeek: 1,
      status: 'active',
      lifts: [sampleLift],
      completedSessions: []
    });

    for (const dist of ['uniform', 'two_same_third_light', undefined] as const) {
      const exported = createBackupExport(makeBackupBase(makePlan(dist)));
      expect(exported.ok).toBe(true);
      if (!exported.ok) return;

      expect(exported.backup.schemaVersion).toBe(2);
      const parsed = validateAndParseBackup(exported.json, backupFallbacks);
      expect(parsed.ok).toBe(true);
      if (!parsed.ok) return;

      expect(parsed.payload.backup.data.progressions.activeProgression?.weeklyDistribution).toBe(dist);
    }
  });

  it('rifiuta valori sconosciuti, non stringa e weeklyDistribution su programmi diversi da Tidow', () => {
    const baseInvalidValue = createBackupExport(
      makeBackupBase({
        id: 'prog_bad_1',
        approachId: 'tidow_distribuito',
        approachName: 'Metodo Distribuito (Tidow)',
        startedAt: '2026-12-01T09:00:00.000Z',
        totalWeeks: 12,
        daysPerWeek: 3,
        weeklyDistribution: 'uniform',
        currentWeek: 1,
        currentDayInWeek: 1,
        status: 'active',
        lifts: [sampleLift],
        completedSessions: []
      })
    );
    expect(baseInvalidValue.ok).toBe(true);
    if (!baseInvalidValue.ok) return;

    const unknownDist = JSON.parse(baseInvalidValue.json);
    unknownDist.data.progressions.activeProgression.weeklyDistribution = 'mixed_random';
    const resUnknown = validateAndParseBackup(JSON.stringify(unknownDist), backupFallbacks);
    expect(resUnknown.ok).toBe(false);
    if (!resUnknown.ok) expect(resUnknown.code).toBe('VALIDATION_ERROR');

    const nonStringDist = JSON.parse(baseInvalidValue.json);
    nonStringDist.data.progressions.activeProgression.weeklyDistribution = 123;
    const resNonString = validateAndParseBackup(JSON.stringify(nonStringDist), backupFallbacks);
    expect(resNonString.ok).toBe(false);
    if (!resNonString.ok) expect(resNonString.code).toBe('VALIDATION_ERROR');

    const nonTidowDist = JSON.parse(baseInvalidValue.json);
    nonTidowDist.data.progressions.activeProgression.approachId = 'dup_ondulata';
    nonTidowDist.data.progressions.activeProgression.totalWeeks = 6;
    const resNonTidow = validateAndParseBackup(JSON.stringify(nonTidowDist), backupFallbacks);
    expect(resNonTidow.ok).toBe(false);
    if (!resNonTidow.ok) expect(resNonTidow.code).toBe('VALIDATION_ERROR');
  });

  it('TIDOW-2-R1: preserva i backup legacy con daysPerWeek storici e valida 1–3 interi con weeklyDistribution esplicita', () => {
    const basePlan = (
      daysPerWeek: number,
      weeklyDistribution?: TidowWeeklyDistribution
    ): ActiveProgressionPlan => ({
      id: 'prog_bk_r1',
      approachId: 'tidow_distribuito',
      approachName: 'Metodo Distribuito (Tidow)',
      startedAt: '2026-12-01T09:00:00.000Z',
      totalWeeks: 12,
      daysPerWeek,
      ...(weeklyDistribution !== undefined ? { weeklyDistribution } : {}),
      currentWeek: 1,
      currentDayInWeek: 1,
      status: 'active',
      lifts: [sampleLift],
      completedSessions: []
    });

    // Legacy senza weeklyDistribution: accetta valori storici (4 e 2.5) senza nuove restrizioni
    for (const legacyDays of [4, 2.5]) {
      const legacyExport = createBackupExport(makeBackupBase(basePlan(legacyDays, undefined)));
      expect(legacyExport.ok).toBe(true);
      if (!legacyExport.ok) return;

      const parsedLegacy = validateAndParseBackup(legacyExport.json, backupFallbacks);
      expect(parsedLegacy.ok).toBe(true);
      if (!parsedLegacy.ok) return;

      expect(parsedLegacy.payload.backup.data.progressions.activeProgression?.daysPerWeek).toBe(
        legacyDays
      );
      expect(
        parsedLegacy.payload.backup.data.progressions.activeProgression?.weeklyDistribution
      ).toBeUndefined();
    }

    // Tidow con weeklyDistribution esplicita e daysPerWeek non intero (2.5) o > 3 (4): rifiutato
    for (const dist of ['uniform', 'two_same_third_light'] as const) {
      const validTemplate = createBackupExport(makeBackupBase(basePlan(3, dist)));
      expect(validTemplate.ok).toBe(true);
      if (!validTemplate.ok) return;

      for (const badDays of [2.5, 4]) {
        const badPayload = JSON.parse(validTemplate.json);
        badPayload.data.progressions.activeProgression.daysPerWeek = badDays;
        const parsedBad = validateAndParseBackup(JSON.stringify(badPayload), backupFallbacks);
        expect(parsedBad.ok).toBe(false);
        if (!parsedBad.ok) expect(parsedBad.code).toBe('VALIDATION_ERROR');
      }
    }

    // Tidow valido con weeklyDistribution esplicita e 1, 2 o 3 sedute: accettato
    for (const dist of ['uniform', 'two_same_third_light'] as const) {
      for (const validDays of [1, 2, 3]) {
        const validExport = createBackupExport(makeBackupBase(basePlan(validDays, dist)));
        expect(validExport.ok).toBe(true);
        if (!validExport.ok) return;

        const parsedValid = validateAndParseBackup(validExport.json, backupFallbacks);
        expect(parsedValid.ok).toBe(true);
        if (!parsedValid.ok) return;

        expect(parsedValid.payload.backup.data.progressions.activeProgression?.daysPerWeek).toBe(
          validDays
        );
        expect(
          parsedValid.payload.backup.data.progressions.activeProgression?.weeklyDistribution
        ).toBe(dist);
      }
    }
  });
});
