// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { ThemeProvider } from '../context/ThemeContext';
import { WorkoutProvider } from '../context/WorkoutContext';
import { HeartRateProvider } from '../context/HeartRateContext';
import { ActiveWorkoutView } from '../components/ActiveWorkoutView';
import { WorkoutHistoryView } from '../components/WorkoutHistoryView';
import { STORAGE_KEYS } from '../utils/storagePersistence';
import {
  buildMetconResultPresentation,
  formatMetconClock
} from '../utils/metconResultPresentation';
import type { MetconResultLog, WorkoutSessionLog } from '../types/workout';
import type { MetconIntervalSequenceSpec } from '../types/metconDomain';
import {
  buildIntervalExecutionPlan,
  createInitialIntervalExecutionState
} from '../utils/intervalEngine';
import { resolveCompletionOutcome } from '../utils/metconDomainContracts';

const BASE_TIME = new Date('2027-01-01T12:00:00.000Z').getTime();

function renderHistory(sessions: WorkoutSessionLog[]) {
  window.localStorage.setItem(STORAGE_KEYS.SESSION_LOGS, JSON.stringify(sessions));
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

function renderActiveSession(session: WorkoutSessionLog) {
  window.localStorage.setItem(STORAGE_KEYS.ACTIVE_SESSION, JSON.stringify(session));
  return render(
    <ThemeProvider>
      <WorkoutProvider>
        <HeartRateProvider>
          <ActiveWorkoutView />
        </HeartRateProvider>
      </WorkoutProvider>
    </ThemeProvider>
  );
}

function makeForTimeCompletedMetcon(
  overrides: Partial<MetconResultLog> = {}
): MetconResultLog {
  return {
    title: 'Sprint For Time',
    type: 'for_time',
    movements: [
      {
        variantId: 'burpee',
        name: 'Burpee',
        repsOrDist: '10 rip',
        prescriptionUnit: 'ripetizioni',
        repsNum: 10,
        note: 'Petto a terra completo'
      }
    ],
    roundsCompleted: 3,
    targetRounds: 3,
    partialReps: 0,
    elapsedTimeSec: 3,
    finishedBeforeCap: true,
    sensations: 'Ottimo passo nel finale',
    instructions: 'Eseguire i 3 giri senza pause lunghe',
    executionStatus: 'completed',
    completionRecord: {
      timerOutcome: 'protocol_finished',
      completionState: 'completed',
      evidenceKind: 'objective_complete',
      manualConfirmationApplied: false,
      roundsCompleted: 3,
      targetRounds: 3,
      partialReps: 0,
      finishedBeforeCap: true
    },
    ...overrides
  };
}

function makeSession(overrides: Partial<WorkoutSessionLog> = {}): WorkoutSessionLog {
  return {
    id: 'sess-1',
    routineId: 'metcon_standalone',
    routineTitle: 'Seduta Metcon',
    date: '2027-01-01T11:59:18.000Z',
    startTime: BASE_TIME - 42_000,
    endTime: BASE_TIME,
    durationSec: 42,
    completed: true,
    exerciseLogs: [],
    totalActualRestSec: 0,
    averageRestSec: 0,
    restPeriods: [],
    ...overrides
  };
}

describe('METCON-RESULTS-1 — Riepilogo pre-salvataggio, score e storico P0', () => {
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

  it('1. For Time completato: score "0:03" e durata seduta "42s" mostrati separatamente (helper + card + dettaglio)', () => {
    const metcon = makeForTimeCompletedMetcon();
    const pres = buildMetconResultPresentation(metcon, { context: 'history' });

    expect(formatMetconClock(3)).toBe('0:03');
    expect(pres.forTimeScoreSec).toBe(3);
    expect(pres.formattedForTimeScore).toBe('0:03');
    expect(pres.formattedElapsed).toBe('0:03');
    expect(pres.statusKind).toBe('completed');
    expect(pres.statusLabel).toBe('Completato');
    expect(pres.roundsText).toBe('3/3');

    renderHistory([makeSession({ metconLog: metcon })]);

    const card = screen.getByText('Seduta Metcon').closest('article')!;
    expect(within(card).getByText('Score')).toBeTruthy();
    expect(within(card).getByText('0:03')).toBeTruthy();
    expect(within(card).getByText('42s')).toBeTruthy();
    expect(within(card).getByText('3/3')).toBeTruthy();
    expect(within(card).getByText('For Time')).toBeTruthy();
    expect(within(card).getByText('Completato')).toBeTruthy();

    fireEvent.click(within(card).getByRole('button', { name: 'Mostra dettagli' }));
    expect(within(card).getByText(/Score For Time:/)).toBeTruthy();
    expect(within(card).getByText(/Tempo effettivo:/)).toBeTruthy();
    expect(within(card).getByText(/Durata seduta:/)).toBeTruthy();
  });

  it('2. For Time con time cap raggiunto: nessuno score di completamento', () => {
    const metcon = makeForTimeCompletedMetcon({
      roundsCompleted: 2,
      targetRounds: 3,
      timeCapSec: 600,
      elapsedTimeSec: 600,
      finishedBeforeCap: false,
      executionStatus: 'completed',
      completionRecord: {
        timerOutcome: 'time_cap_reached',
        completionState: 'partial',
        evidenceKind: 'objective_incomplete',
        manualConfirmationApplied: false,
        roundsCompleted: 2,
        targetRounds: 3,
        partialReps: 0,
        finishedBeforeCap: false
      }
    });

    const pres = buildMetconResultPresentation(metcon, { context: 'history' });
    expect(pres.forTimeScoreSec).toBeNull();
    expect(pres.formattedForTimeScore).toBeNull();
    expect(pres.formattedElapsed).toBe('10:00');
    expect(pres.formattedTimeCap).toBe('10:00');
    expect(pres.statusKind).toBe('time_cap');
    expect(pres.statusLabel).toBe('Time Cap');
    expect(pres.roundsText).toBe('2/3');

    renderHistory([makeSession({ durationSec: 650, metconLog: metcon })]);
    const card = screen.getByText('Seduta Metcon').closest('article')!;
    expect(within(card).queryByText('Score')).toBeNull();
    expect(within(card).getByText('Tempo Metcon')).toBeTruthy();
    expect(within(card).getByText('10:00')).toBeTruthy();
    expect(within(card).getByText('Time Cap')).toBeTruthy();
    expect(within(card).getByText('2/3')).toBeTruthy();
  });

  it('3. For Time interrotto: stato "Interrotto", nessuno score e tempo effettivo coerente', () => {
    const metcon = makeForTimeCompletedMetcon({
      roundsCompleted: 1,
      targetRounds: 3,
      elapsedTimeSec: 15,
      finishedBeforeCap: false,
      executionStatus: 'started',
      completionRecord: {
        timerOutcome: 'interrupted',
        completionState: 'partial',
        evidenceKind: 'objective_incomplete',
        manualConfirmationApplied: false,
        roundsCompleted: 1,
        targetRounds: 3,
        partialReps: 0,
        finishedBeforeCap: false
      }
    });

    const pres = buildMetconResultPresentation(metcon, { context: 'history' });
    expect(pres.forTimeScoreSec).toBeNull();
    expect(pres.formattedElapsed).toBe('0:15');
    expect(pres.statusKind).toBe('interrupted');
    expect(pres.statusLabel).toBe('Interrotto');

    renderHistory([makeSession({ durationSec: 55, metconLog: metcon })]);
    const card = screen.getByText('Seduta Metcon').closest('article')!;
    expect(within(card).queryByText('Score')).toBeNull();
    expect(within(card).getByText('0:15')).toBeTruthy();
    expect(within(card).getByText('Interrotto')).toBeTruthy();
    expect(within(card).getByText('55s')).toBeTruthy();
  });

  it('4. Seduta solo Metcon: riepilogo pre-salvataggio e indicatore superiore senza "0 serie su 0" o "0/0"', () => {
    const active = makeSession({
      completed: false,
      endTime: undefined,
      durationSec: 42,
      startTime: BASE_TIME - 42_000,
      metconLog: makeForTimeCompletedMetcon()
    });

    renderActiveSession(active);

    // Header indicator must not display 0/0 for pure Metcon
    expect(screen.queryByText(/0\/0/)).toBeNull();
    expect(screen.getByText(/For Time · 0:03/)).toBeTruthy();

    fireEvent.click(screen.getAllByRole('button', { name: /Termina/i })[0]);

    const dialog = screen.getByRole('alertdialog');
    expect(within(dialog).queryByText(/Completate 0 serie su 0/i)).toBeNull();
    expect(within(dialog).getByText(/For Time/)).toBeTruthy();
    expect(within(dialog).getByText(/Completato/)).toBeTruthy();
    expect(within(dialog).getByText(/Score 0:03/)).toBeTruthy();
    expect(within(dialog).getByText(/Giri: 3\/3/)).toBeTruthy();
    expect(within(dialog).getByText(/Durata seduta: 0:42/)).toBeTruthy();
    expect(within(dialog).getByText(/kcal stimate/)).toBeTruthy();
  });

  it('5. Seduta mista pesi + Metcon: entrambe le attività rappresentate separatamente nel pre-salvataggio', () => {
    const active = makeSession({
      routineId: 'custom_empty_session',
      routineTitle: 'Seduta Mista',
      completed: false,
      endTime: undefined,
      startTime: BASE_TIME - 180_000,
      exerciseLogs: [
        {
          variantId: 'panca_piana',
          variantName: 'Panca Piana',
          isFondamentale: true,
          sets: [
            {
              setNumber: 1,
              targetWeight: 80,
              targetReps: 5,
              actualWeight: 80,
              actualReps: 5,
              completed: true
            },
            {
              setNumber: 2,
              targetWeight: 80,
              targetReps: 5,
              actualWeight: 80,
              actualReps: 5,
              completed: false
            }
          ]
        }
      ],
      metconLog: makeForTimeCompletedMetcon({ elapsedTimeSec: 95 })
    });

    renderActiveSession(active);
    // Header keeps traditional series counter for mixed session
    expect(screen.getByText(/1\/2 · Rip\./)).toBeTruthy();

    fireEvent.click(screen.getAllByRole('button', { name: /Termina/i })[0]);

    const dialog = screen.getByRole('alertdialog');
    // Traditional sets strictly separate from Metcon rounds
    expect(within(dialog).getByText(/Completate 1 serie su 2 in 3:00/i)).toBeTruthy();
    expect(within(dialog).getByText(/Metcon \(For Time\)/)).toBeTruthy();
    expect(within(dialog).getByText(/Score 1:35/)).toBeTruthy();
    expect(within(dialog).getByText(/Giri: 3\/3/)).toBeTruthy();
  });

  it('6. Metcon non avviato (For Time planned e INTERVAL iniziale): avviso coerente con mancata archiviazione', () => {
    const seq: MetconIntervalSequenceSpec = {
      repeatMode: 'full_sequence',
      rounds: 2,
      restMode: 'after_each_station',
      stations: [
        {
          id: 'st_1',
          order: 0,
          label: 'Stazione 1',
          completionTrigger: 'duration',
          workSec: 30,
          restAfterSec: 15,
          movements: [
            {
              variantId: 'vogatore_metcon',
              name: 'Vogatore',
              repsOrDist: '30s',
              prescriptionUnit: 'secondi',
              durationSec: 30
            }
          ]
        }
      ]
    };
    const planRes = buildIntervalExecutionPlan(seq);
    expect(planRes.ok).toBe(true);
    const initialIntervalState = planRes.ok
      ? createInitialIntervalExecutionState(planRes.value)
      : undefined;

    const unstartedInterval: MetconResultLog = {
      title: 'Interval Nuovo',
      type: 'interval',
      movements: [...seq.stations[0].movements],
      roundsCompleted: 0,
      partialReps: 0,
      elapsedTimeSec: 0,
      sensations: '',
      executionStatus: 'planned',
      intervalSequence: seq,
      intervalState: initialIntervalState
    };

    const intervalPres = buildMetconResultPresentation(unstartedInterval, {
      context: 'pre_save',
      nowMs: BASE_TIME
    });
    expect(intervalPres.statusKind).toBe('not_started');
    expect(intervalPres.statusLabel).toBe('Non avviato');
    expect(intervalPres.willBeArchived).toBe(false);

    const activeUnstarted = makeSession({
      completed: false,
      endTime: undefined,
      startTime: BASE_TIME - 10_000,
      metconLog: unstartedInterval
    });

    renderActiveSession(activeUnstarted);
    fireEvent.click(screen.getAllByRole('button', { name: /Termina/i })[0]);

    const dialog = screen.getByRole('alertdialog');
    expect(within(dialog).getByText(/Non avviato/)).toBeTruthy();
    expect(
      within(dialog).getByText(/Metcon non avviato: non verrà archiviato nello storico\./)
    ).toBeTruthy();
    expect(within(dialog).queryByText(/Completato/)).toBeNull();
  });

  it('7. Istruzioni, note movimento e sensazioni: tre contenuti distinti; omissione pulita quando vuoti', () => {
    const withAllNotes = makeSession({
      id: 'sess-notes-full',
      routineTitle: 'Metcon Con Note',
      metconLog: makeForTimeCompletedMetcon({
        instructions: 'Mantieni ritmo costante',
        sensations: 'Gambe pesanti al giro 2',
        movements: [
          {
            variantId: 'burpee',
            name: 'Burpee',
            repsOrDist: '10 rip',
            prescriptionUnit: 'ripetizioni',
            repsNum: 10,
            note: 'Step-back consentito'
          },
          {
            variantId: 'air_squat',
            name: 'Air Squat',
            repsOrDist: '20 rip',
            prescriptionUnit: 'ripetizioni',
            repsNum: 20,
            note: '   '
          }
        ]
      })
    });

    const withoutNotes = makeSession({
      id: 'sess-notes-empty',
      routineTitle: 'Metcon Senza Note',
      date: '2027-01-01T10:00:00.000Z',
      startTime: BASE_TIME - 7_200_000,
      endTime: BASE_TIME - 7_158_000,
      metconLog: makeForTimeCompletedMetcon({
        instructions: '   ',
        sensations: '',
        movements: [
          {
            variantId: 'burpee',
            name: 'Burpee',
            repsOrDist: '10 rip',
            prescriptionUnit: 'ripetizioni',
            repsNum: 10
          }
        ]
      })
    });

    renderHistory([withAllNotes, withoutNotes]);

    const fullCard = screen.getByText('Metcon Con Note').closest('article')!;
    fireEvent.click(within(fullCard).getByRole('button', { name: 'Mostra dettagli' }));
    expect(within(fullCard).getByText(/Istruzioni circuito:/)).toBeTruthy();
    expect(within(fullCard).getByText('Mantieni ritmo costante')).toBeTruthy();
    expect(within(fullCard).getByText('Step-back consentito')).toBeTruthy();
    expect(within(fullCard).getByText(/Sensazioni:/)).toBeTruthy();
    expect(within(fullCard).getByText('"Gambe pesanti al giro 2"')).toBeTruthy();

    const emptyCard = screen.getByText('Metcon Senza Note').closest('article')!;
    fireEvent.click(within(emptyCard).getByRole('button', { name: 'Mostra dettagli' }));
    expect(within(emptyCard).queryByText(/Istruzioni circuito:/)).toBeNull();
    expect(within(emptyCard).queryByText(/Sensazioni:/)).toBeNull();
  });

  it('8. Record legacy privi di executionStatus/completionRecord/timeCapSec: nessun crash e nessun dato inventato', () => {
    const legacyEmom: MetconResultLog = {
      title: 'EMOM Legacy',
      type: 'emom',
      movements: [
        {
          name: 'Push-up',
          repsOrDist: '10 rip'
        }
      ],
      roundsCompleted: 5,
      partialReps: 0,
      elapsedTimeSec: 300,
      sensations: ''
    };
    const emomPres = buildMetconResultPresentation(legacyEmom, { context: 'history' });
    expect(emomPres.statusKind).toBe('partial');
    expect(emomPres.statusLabel).toBe('Parziale');
    expect(emomPres.forTimeScoreSec).toBeNull();
    expect(emomPres.explicitTimeCapSec).toBeNull();
    expect(emomPres.formattedElapsed).toBe('5:00');

    const legacyAmrap: MetconResultLog = {
      title: 'AMRAP Legacy Senza Cap',
      type: 'amrap',
      movements: [
        {
          name: 'Air Squat',
          repsOrDist: '15 rip'
        }
      ],
      roundsCompleted: 4,
      partialReps: 2,
      elapsedTimeSec: 480,
      sensations: ''
    };
    const amrapPres = buildMetconResultPresentation(legacyAmrap, { context: 'history' });
    // Must not invent explicit time cap when timeCapSec was never stored
    expect(amrapPres.explicitTimeCapSec).toBeNull();
    expect(amrapPres.formattedTimeCap).toBeNull();
    expect(amrapPres.statusKind).toBe('partial');
    expect(amrapPres.roundsText).toBe('4 +2');

    // Legacy For Time with missing targetRounds and zero elapsed: undetermined, no badge invented
    const legacyEmptyForTime: MetconResultLog = {
      title: 'FT Legacy Vuoto',
      type: 'for_time',
      movements: [{ name: 'Burpee', repsOrDist: '10 rip' }],
      roundsCompleted: 0,
      partialReps: 0,
      elapsedTimeSec: 0,
      sensations: ''
    };
    const emptyFtPres = buildMetconResultPresentation(legacyEmptyForTime, {
      context: 'history'
    });
    expect(emptyFtPres.forTimeScoreSec).toBeNull();
    expect(emptyFtPres.statusKind).toBe('undetermined');
    expect(emptyFtPres.statusLabel).toBeNull();

    // Renders legacy EMOM without crashing and without inventing a Time Cap label
    renderHistory([
      makeSession({ id: 'sess-legacy', routineTitle: 'Legacy EMOM', metconLog: legacyEmom })
    ]);
    const card = screen.getByText('Legacy EMOM').closest('article')!;
    fireEvent.click(within(card).getByRole('button', { name: 'Mostra dettagli' }));
    expect(within(card).getAllByText('5:00').length).toBeGreaterThanOrEqual(2);
    expect(within(card).queryByText(/Time Cap:/)).toBeNull();
  });

  it('9. Nessuna regressione su durata seduta e riepilogo standard solo pesi', () => {
    const strengthSession = makeSession({
      id: 'sess-strength',
      routineId: 'routine-1',
      routineTitle: 'Full Body',
      completed: false,
      endTime: undefined,
      startTime: BASE_TIME - 125_000,
      durationSec: 125,
      exerciseLogs: [
        {
          variantId: 'squat',
          variantName: 'Squat',
          isFondamentale: true,
          sets: [
            {
              setNumber: 1,
              targetWeight: 100,
              targetReps: 5,
              actualWeight: 100,
              actualReps: 5,
              completed: true
            }
          ]
        }
      ]
    });

    renderActiveSession(strengthSession);
    expect(screen.getByText(/1\/1 · Rip\./)).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: /Termina/i })[0]);

    const dialog = screen.getByRole('alertdialog');
    expect(within(dialog).getByText(/Completate 1 serie su 1 in 2:05/i)).toBeTruthy();
    expect(within(dialog).queryByText(/Metcon/)).toBeNull();
  });
});

describe('METCON-RESULTS-1-R1 — Evidenza di completamento e ramo protocol_finished', () => {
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

  it('T1 — AMRAP terminato senza lavoro: stato neutro awaiting_verification, mai completed e mai 100%', () => {
    const completionRecord = resolveCompletionOutcome({
      protocolKind: 'amrap',
      timerOutcome: 'protocol_finished',
      roundsCompleted: 0,
      partialReps: 0
    });
    expect(completionRecord.completionState).toBe('unverified');
    expect(completionRecord.evidenceKind).toBe('insufficient_evidence');

    const amrapZeroWork: MetconResultLog = {
      title: 'AMRAP Vuoto',
      type: 'amrap',
      movements: [{ name: 'Burpee', repsOrDist: '10 rip' }],
      roundsCompleted: 0,
      partialReps: 0,
      timeCapSec: 600,
      elapsedTimeSec: 600,
      sensations: '',
      executionStatus: 'completed',
      completionRecord
    };

    const historyPres = buildMetconResultPresentation(amrapZeroWork, { context: 'history' });
    expect(historyPres.statusKind).toBe('awaiting_verification');
    expect(historyPres.statusLabel).toBe('Timer terminato · da verificare');
    expect(historyPres.statusTone).toBe('warning');
    expect(historyPres.forTimeScoreSec).toBeNull();
    expect(historyPres.roundsText).toBe('0');

    const preSavePres = buildMetconResultPresentation(amrapZeroWork, {
      context: 'pre_save',
      nowMs: BASE_TIME
    });
    expect(preSavePres.statusKind).toBe('awaiting_verification');
    expect(preSavePres.statusLabel).toBe('Timer terminato · da verificare');

    const { container } = renderActiveSession(
      makeSession({
        id: 'sess-amrap-empty',
        routineTitle: 'AMRAP Zero Lavoro',
        completed: false,
        endTime: undefined,
        startTime: BASE_TIME - 600_000,
        metconLog: amrapZeroWork
      })
    );
    const progressBar = container.querySelector('header .bg-emerald-500.h-full') as HTMLElement | null;
    expect(progressBar).not.toBeNull();
    expect(progressBar!.style.width).toBe('0%');
    expect(screen.getByText(/AMRAP · 10:00/)).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: /Termina/i })[0]);
    const dialog = screen.getByRole('alertdialog');
    expect(within(dialog).queryByText(/Completato/)).toBeNull();
    expect(within(dialog).getByText(/Timer terminato · da verificare/)).toBeTruthy();

    cleanup();

    renderHistory([
      makeSession({
        id: 'sess-amrap-empty-hist',
        routineTitle: 'AMRAP Zero Storico',
        durationSec: 605,
        metconLog: amrapZeroWork
      })
    ]);
    const card = screen.getByText('AMRAP Zero Storico').closest('article')!;
    expect(within(card).queryByText('Completato')).toBeNull();
    expect(within(card).getByText('Timer terminato · da verificare')).toBeTruthy();
    expect(within(card).getByText('10:00')).toBeTruthy();
  });

  it('T2 — Caso generico unverified / insufficient_evidence sul ramo protocol_finished non diventa mai completed', () => {
    const inconsistentAmrap: MetconResultLog = {
      title: 'AMRAP Incoerente',
      type: 'amrap',
      movements: [{ name: 'Air Squat', repsOrDist: '15 rip' }],
      roundsCompleted: 2,
      partialReps: 0,
      timeCapSec: 480,
      elapsedTimeSec: 480,
      sensations: '',
      completionRecord: {
        timerOutcome: 'protocol_finished',
        completionState: 'completed',
        evidenceKind: 'insufficient_evidence',
        manualConfirmationApplied: false,
        roundsCompleted: 2,
        partialReps: 0
      }
    };
    const pres = buildMetconResultPresentation(inconsistentAmrap, { context: 'history' });
    expect(pres.statusKind).toBe('awaiting_verification');
    expect(pres.statusKind).not.toBe('completed');
    expect(pres.statusLabel).toBe('Timer terminato · da verificare');
  });

  it('T3 — Completamento oggettivo valido resta completed (AMRAP con lavoro, rounds_cap con target raggiunto, interval completo)', () => {
    const amrapDone: MetconResultLog = {
      title: 'AMRAP Valido',
      type: 'amrap',
      movements: [{ name: 'Push-up', repsOrDist: '10 rip' }],
      roundsCompleted: 3,
      partialReps: 4,
      timeCapSec: 600,
      elapsedTimeSec: 600,
      sensations: '',
      completionRecord: resolveCompletionOutcome({
        protocolKind: 'amrap',
        timerOutcome: 'protocol_finished',
        roundsCompleted: 3,
        partialReps: 4
      })
    };
    expect(amrapDone.completionRecord?.completionState).toBe('completed');
    expect(amrapDone.completionRecord?.evidenceKind).toBe('objective_complete');
    const amrapPres = buildMetconResultPresentation(amrapDone, { context: 'history' });
    expect(amrapPres.statusKind).toBe('completed');
    expect(amrapPres.statusLabel).toBe('Completato');
    expect(amrapPres.roundsText).toBe('3 +4');

    const roundsCapDone: MetconResultLog = {
      title: 'Rounds Cap Valido',
      type: 'rounds_cap',
      movements: [{ name: 'Kettlebell Swing', repsOrDist: '15 rip' }],
      roundsCompleted: 5,
      targetRounds: 5,
      partialReps: 0,
      timeCapSec: 600,
      elapsedTimeSec: 540,
      sensations: '',
      completionRecord: resolveCompletionOutcome({
        protocolKind: 'rounds_cap',
        timerOutcome: 'protocol_finished',
        roundsCompleted: 5,
        targetRounds: 5
      })
    };
    const rcPres = buildMetconResultPresentation(roundsCapDone, { context: 'history' });
    expect(rcPres.statusKind).toBe('completed');
    expect(rcPres.statusLabel).toBe('Completato');
    expect(rcPres.roundsText).toBe('5/5');
  });

  it('T4 — Completamento confermato manualmente resta manual_confirmed distinto da completed', () => {
    const amrapManual: MetconResultLog = {
      title: 'AMRAP Confermato',
      type: 'amrap',
      movements: [{ name: 'Row', repsOrDist: '200 m' }],
      roundsCompleted: 0,
      partialReps: 0,
      timeCapSec: 600,
      elapsedTimeSec: 600,
      sensations: '',
      completionRecord: resolveCompletionOutcome({
        protocolKind: 'amrap',
        timerOutcome: 'protocol_finished',
        roundsCompleted: 0,
        partialReps: 0,
        userConfirmedComplete: true
      })
    };
    expect(amrapManual.completionRecord?.evidenceKind).toBe('user_confirmed');
    const pres = buildMetconResultPresentation(amrapManual, { context: 'history' });
    expect(pres.statusKind).toBe('manual_confirmed');
    expect(pres.statusLabel).toBe('Confermato manualmente');
    expect(pres.statusTone).toBe('info');
  });

  it('T5 — Risultato parziale con evidenza valida resta partial', () => {
    const roundsCapPartial: MetconResultLog = {
      title: 'Rounds Cap Parziale',
      type: 'rounds_cap',
      movements: [{ name: 'Air Squat', repsOrDist: '20 rip' }],
      roundsCompleted: 3,
      targetRounds: 5,
      partialReps: 0,
      timeCapSec: 600,
      elapsedTimeSec: 600,
      sensations: '',
      completionRecord: resolveCompletionOutcome({
        protocolKind: 'rounds_cap',
        timerOutcome: 'protocol_finished',
        roundsCompleted: 3,
        targetRounds: 5
      })
    };
    expect(roundsCapPartial.completionRecord?.completionState).toBe('partial');
    const rcPres = buildMetconResultPresentation(roundsCapPartial, { context: 'history' });
    expect(rcPres.statusKind).toBe('partial');
    expect(rcPres.statusLabel).toBe('Parziale');

    const emomPartial: MetconResultLog = {
      title: 'EMOM Parziale',
      type: 'emom',
      movements: [{ name: 'Burpee', repsOrDist: '8 rip' }],
      roundsCompleted: 4,
      partialReps: 0,
      elapsedTimeSec: 360,
      sensations: '',
      completionRecord: resolveCompletionOutcome({
        protocolKind: 'emom',
        timerOutcome: 'protocol_finished',
        roundsCompleted: 4,
        missingVolumeKnown: true
      })
    };
    expect(emomPartial.completionRecord?.completionState).toBe('partial');
    const emomPres = buildMetconResultPresentation(emomPartial, { context: 'history' });
    expect(emomPres.statusKind).toBe('partial');
    expect(emomPres.statusLabel).toBe('Parziale');
  });

  it('T6 — Altri protocolli con protocol_finished ed evidenza insufficiente non vengono mai classificati completed', () => {
    // rounds_cap without targetRounds -> resolveCompletionOutcome returns unverified / insufficient_evidence
    const rcUnverifiedRec = resolveCompletionOutcome({
      protocolKind: 'rounds_cap',
      timerOutcome: 'protocol_finished',
      roundsCompleted: 2
    });
    expect(rcUnverifiedRec.completionState).toBe('unverified');
    expect(rcUnverifiedRec.evidenceKind).toBe('insufficient_evidence');
    const rcPres = buildMetconResultPresentation(
      {
        title: 'Rounds Cap Senza Target',
        type: 'rounds_cap',
        movements: [{ name: 'Push-up', repsOrDist: '10 rip' }],
        roundsCompleted: 2,
        partialReps: 0,
        timeCapSec: 600,
        elapsedTimeSec: 600,
        sensations: '',
        completionRecord: rcUnverifiedRec
      },
      { context: 'history' }
    );
    expect(rcPres.statusKind).toBe('awaiting_verification');
    expect(rcPres.statusLabel).toBe('Timer terminato · da verificare');

    // interval without stationResults -> unverified / insufficient_evidence (not completed, not falsely partial)
    const intervalUnverifiedRec = resolveCompletionOutcome({
      protocolKind: 'interval',
      timerOutcome: 'protocol_finished'
    });
    expect(intervalUnverifiedRec.completionState).toBe('unverified');
    expect(intervalUnverifiedRec.evidenceKind).toBe('insufficient_evidence');
    const intervalPres = buildMetconResultPresentation(
      {
        title: 'Interval Senza Stazioni',
        type: 'interval',
        movements: [{ name: 'Row', repsOrDist: '30s' }],
        roundsCompleted: 0,
        partialReps: 0,
        elapsedTimeSec: 120,
        sensations: '',
        completionRecord: intervalUnverifiedRec
      },
      { context: 'history' }
    );
    expect(intervalPres.statusKind).toBe('awaiting_verification');
    expect(intervalPres.statusLabel).toBe('Timer terminato · da verificare');

    // free with unverified / insufficient_evidence -> awaiting_verification (not falsely partial/completed)
    const freeUnverifiedRec = resolveCompletionOutcome({
      protocolKind: 'free',
      timerOutcome: 'protocol_finished',
      roundsCompleted: 0
    });
    expect(freeUnverifiedRec.completionState).toBe('unverified');
    const freePres = buildMetconResultPresentation(
      {
        title: 'Libero Non Verificato',
        type: 'free',
        movements: [{ name: 'Air Squat', repsOrDist: '10 rip' }],
        roundsCompleted: 0,
        partialReps: 0,
        elapsedTimeSec: 180,
        sensations: '',
        completionRecord: freeUnverifiedRec
      },
      { context: 'history' }
    );
    expect(freePres.statusKind).toBe('awaiting_verification');

    // emom / tabata with unverified / insufficient_evidence -> awaiting_verification
    const emomUnverified = buildMetconResultPresentation(
      {
        title: 'EMOM Terminato',
        type: 'emom',
        movements: [{ name: 'Kettlebell Swing', repsOrDist: '12 rip' }],
        roundsCompleted: 0,
        partialReps: 0,
        elapsedTimeSec: 600,
        sensations: '',
        completionRecord: resolveCompletionOutcome({
          protocolKind: 'emom',
          timerOutcome: 'protocol_finished',
          roundsCompleted: 0
        })
      },
      { context: 'history' }
    );
    expect(emomUnverified.statusKind).toBe('awaiting_verification');

    const tabataUnverified = buildMetconResultPresentation(
      {
        title: 'Tabata Terminato',
        type: 'tabata',
        movements: [{ name: 'Burpee', repsOrDist: '20s' }],
        roundsCompleted: 0,
        partialReps: 0,
        elapsedTimeSec: 240,
        sensations: '',
        completionRecord: resolveCompletionOutcome({
          protocolKind: 'tabata',
          timerOutcome: 'protocol_finished',
          roundsCompleted: 0
        })
      },
      { context: 'history' }
    );
    expect(tabataUnverified.statusKind).toBe('awaiting_verification');

    // interval with completed stationResults but inconsistent completionRecord -> awaiting_verification
    const intervalInconsistent = buildMetconResultPresentation(
      {
        title: 'Interval Incoerente',
        type: 'interval',
        movements: [{ name: 'Row', repsOrDist: '30s' }],
        roundsCompleted: 1,
        partialReps: 0,
        elapsedTimeSec: 30,
        sensations: '',
        completionRecord: {
          timerOutcome: 'protocol_finished',
          completionState: 'unverified',
          evidenceKind: 'insufficient_evidence',
          manualConfirmationApplied: false,
          stationResults: [
            {
              stepIndex: 0,
              stationId: 'st_1',
              stationOrder: 0,
              roundNumber: 1,
              stationRepetition: 1,
              totalStationRepetitions: 1,
              completionTrigger: 'duration',
              status: 'completed_by_timer'
            }
          ]
        }
      },
      { context: 'history' }
    );
    expect(intervalInconsistent.statusKind).toBe('awaiting_verification');
  });

  it('T7 — Regressioni legacy: record senza completionRecord o incompleti restano prudenti', () => {
    const legacyAmrapZero: MetconResultLog = {
      title: 'AMRAP Legacy Vuoto',
      type: 'amrap',
      movements: [{ name: 'Burpee', repsOrDist: '10 rip' }],
      roundsCompleted: 0,
      partialReps: 0,
      elapsedTimeSec: 0,
      sensations: ''
    };
    const zeroPres = buildMetconResultPresentation(legacyAmrapZero, { context: 'history' });
    expect(zeroPres.statusKind).toBe('undetermined');
    expect(zeroPres.statusLabel).toBeNull();
    expect(zeroPres.explicitTimeCapSec).toBeNull();

    const legacyRoundsCap: MetconResultLog = {
      title: 'Rounds Cap Legacy',
      type: 'rounds_cap',
      movements: [{ name: 'Air Squat', repsOrDist: '15 rip' }],
      roundsCompleted: 2,
      partialReps: 0,
      elapsedTimeSec: 300,
      sensations: ''
    };
    const rcLegacyPres = buildMetconResultPresentation(legacyRoundsCap, { context: 'history' });
    expect(rcLegacyPres.statusKind).toBe('partial');
    expect(rcLegacyPres.explicitTimeCapSec).toBeNull();
    expect(rcLegacyPres.forTimeScoreSec).toBeNull();
  });
});

