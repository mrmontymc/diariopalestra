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
