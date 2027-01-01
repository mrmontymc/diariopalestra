// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MetconSection } from '../components/MetconSection';
import type { MetconResultLog } from '../types/workout';
import type { MetconIntervalSequenceSpec } from '../types/metconDomain';
import {
  resolveEmomSkipTransition,
  resolveMetconExecutionGuards
} from '../utils/metconExecutionGuards';
import {
  buildIntervalExecutionPlan,
  createInitialIntervalExecutionState
} from '../utils/intervalEngine';

const BASE_TIME = new Date('2026-12-30T10:00:00.000Z').getTime();

function makeLog(overrides: Partial<MetconResultLog> = {}): MetconResultLog {
  return {
    title: 'Guard Test WOD',
    type: 'amrap',
    movements: [
      { name: 'Burpee', repsOrDist: '10 reps' },
      { name: 'Air Squat', repsOrDist: '15 reps' }
    ],
    roundsCompleted: 0,
    partialReps: 0,
    elapsedTimeSec: 0,
    sensations: '',
    ...overrides
  };
}

const ControlledMetcon: React.FC<{
  initial: MetconResultLog;
  onStateChange?: (latest: MetconResultLog) => void;
}> = ({ initial, onStateChange }) => {
  const [log, setLog] = React.useState(initial);
  const handleUpdate = (updater: (prev: MetconResultLog) => MetconResultLog) => {
    setLog(prev => {
      const next = updater(prev);
      onStateChange?.(next);
      return next;
    });
  };
  return (
    <MetconSection
      metconLog={log}
      onUpdate={handleUpdate}
      onOpenCustomizer={vi.fn()}
    />
  );
};

describe('IRONTRACK / METCON — FASE 2: Macchina a stati rigorosa e protezione delle azioni', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(BASE_TIME);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('1. For Time — protezione pre-avvio, 0:00 e blocco post-completamento/cap', () => {
    it('disabilita e rifiuta "Completa Giro" prima dell’avvio e mantiene modificabile il target', () => {
      let latest = makeLog({
        type: 'for_time',
        targetRounds: 3,
        timeCapSec: 300,
        roundsCompleted: 0,
        elapsedTimeSec: 0
      });

      const guards = resolveMetconExecutionGuards(latest, BASE_TIME);
      expect(guards.phase).toBe('not_started');
      expect(guards.canCompleteForTimeRound).toBe(false);
      expect(guards.canEditStructure).toBe(true);
      expect(guards.canStartOrResume).toBe(true);

      const { container } = render(
        <ControlledMetcon initial={latest} onStateChange={next => { latest = next; }} />
      );
      const root = container.querySelector('[data-execution-phase]')!;
      expect(root.getAttribute('data-execution-phase')).toBe('not_started');

      const completeBtn = screen.getByRole('button', { name: /Completa Giro 1 di 3/i });
      expect(completeBtn).toBeDisabled();
      fireEvent.click(completeBtn);
      expect(latest.roundsCompleted).toBe(0);
      expect(latest.finishedBeforeCap).toBeFalsy();

      // Parametro target modificabile prima dell'avvio
      const incTarget = screen.getByRole('button', { name: /Aumenta giri target For Time/i });
      expect(incTarget).not.toBeDisabled();
      fireEvent.click(incTarget);
      expect(latest.targetRounds).toBe(4);
    });

    it('impedisce completamento a 0:00 anche immediatamente dopo l’avvio, poi lo consente con tempo > 0 e blocca target durante esecuzione', () => {
      let latest = makeLog({
        type: 'for_time',
        targetRounds: 2,
        timeCapSec: 300
      });

      render(
        <ControlledMetcon initial={latest} onStateChange={next => { latest = next; }} />
      );

      // Avvio a t=0: elapsedSec è ancora 0 -> "Completa Giro" deve restare bloccato
      fireEvent.click(screen.getByRole('button', { name: /Avvia Cronometro/i }));
      const completeBtnAtZero = screen.getByRole('button', { name: /Completa Giro 1 di 2/i });
      expect(completeBtnAtZero).toBeDisabled();
      fireEvent.click(completeBtnAtZero);
      expect(latest.roundsCompleted).toBe(0);

      // Target bloccato durante esecuzione
      expect(screen.getByRole('button', { name: /Aumenta giri target For Time/i })).toBeDisabled();
      expect(screen.getByRole('button', { name: /Diminuisci giri target For Time/i })).toBeDisabled();

      // Avanzamento a 5s -> ora il completamento giro è consentito
      act(() => {
        vi.advanceTimersByTime(5_000);
      });
      const completeBtn1 = screen.getByRole('button', { name: /Completa Giro 1 di 2/i });
      expect(completeBtn1).not.toBeDisabled();
      fireEvent.click(completeBtn1);
      expect(latest.roundsCompleted).toBe(1);

      // Pausa e ripresa preservano stato e risultato
      fireEvent.click(screen.getByRole('button', { name: /Pausa/i }));
      expect(resolveMetconExecutionGuards(latest, Date.now()).phase).toBe('paused');
      expect(latest.roundsCompleted).toBe(1);
      expect(screen.getByRole('button', { name: /Aumenta giri target For Time/i })).toBeDisabled();

      fireEvent.click(screen.getByRole('button', { name: /Avvia Cronometro/i }));
      act(() => {
        vi.advanceTimersByTime(10_000);
      });
      fireEvent.click(screen.getByRole('button', { name: /Completa Ultimo Giro e Ferma Tempo/i }));
      expect(latest.roundsCompleted).toBe(2);
      expect(latest.finishedBeforeCap).toBe(true);
      expect(latest.activeTimerStartedAt).toBeUndefined();

      // Dopo completamento: target bloccato, riavvio bloccato
      expect(screen.getByRole('button', { name: /Aumenta giri target For Time/i })).toBeDisabled();
      expect(screen.getByRole('button', { name: /Avvia Cronometro/i })).toBeDisabled();
    });

    it('blocca target, riavvio e completamento dopo raggiungimento Time Cap', () => {
      const capped = makeLog({
        type: 'for_time',
        targetRounds: 5,
        timeCapSec: 120,
        elapsedTimeSec: 120,
        roundsCompleted: 2,
        finishedBeforeCap: false
      });

      const guards = resolveMetconExecutionGuards(capped, BASE_TIME);
      expect(guards.phase).toBe('expired');
      expect(guards.canCompleteForTimeRound).toBe(false);
      expect(guards.canEditStructure).toBe(false);
      expect(guards.canToggleTimer).toBe(false);

      render(<ControlledMetcon initial={capped} />);
      expect(screen.getByRole('button', { name: /Avvia Cronometro/i })).toBeDisabled();
      expect(screen.getByRole('button', { name: /Aumenta giri target For Time/i })).toBeDisabled();
      expect(screen.getByRole('button', { name: /Diminuisci giri target For Time/i })).toBeDisabled();
    });
  });

  describe('2. AMRAP — blocco pre-avvio, scoring in esecuzione e blocco post-scadenza/conferma', () => {
    it('blocca giri/reps prima dell’avvio ma lascia modificabile il cap durata', () => {
      let latest = makeLog({
        type: 'amrap',
        timeCapSec: 300
      });

      render(
        <ControlledMetcon initial={latest} onStateChange={next => { latest = next; }} />
      );

      expect(screen.getByRole('button', { name: /\+1 Giro Completo/i })).toBeDisabled();
      expect(screen.getByRole('button', { name: /Correggi Giro \(-1\)/i })).toBeDisabled();
      expect(screen.getByRole('button', { name: 'Aumenta ripetizioni parziali' })).toBeDisabled();
      expect(screen.getByRole('button', { name: 'Diminuisci ripetizioni parziali' })).toBeDisabled();

      // Cap modificabile prima dell'avvio
      const tenMinBtn = screen.getByRole('button', { name: "10'" });
      expect(tenMinBtn).not.toBeDisabled();
      fireEvent.click(tenMinBtn);
      expect(latest.timeCapSec).toBe(600);

      // Tentativo click su bottoni disabilitati non altera punteggio
      fireEvent.click(screen.getByRole('button', { name: /\+1 Giro Completo/i }));
      fireEvent.click(screen.getByRole('button', { name: 'Aumenta ripetizioni parziali' }));
      expect(latest.roundsCompleted).toBe(0);
      expect(latest.partialReps).toBe(0);
    });

    it('consente scoring in running/paused, blocca cap in esecuzione e blocca tutto dopo scadenza', () => {
      let latest = makeLog({
        type: 'amrap',
        timeCapSec: 300
      });

      const { container } = render(
        <ControlledMetcon initial={latest} onStateChange={next => { latest = next; }} />
      );
      const root = container.querySelector('[data-execution-phase]')!;

      fireEvent.click(screen.getByRole('button', { name: /Avvia AMRAP/i }));
      expect(root.getAttribute('data-execution-phase')).toBe('running');
      expect(screen.getByRole('button', { name: "10'" })).toBeDisabled();

      fireEvent.click(screen.getByRole('button', { name: /\+1 Giro Completo/i }));
      fireEvent.click(screen.getByRole('button', { name: 'Aumenta ripetizioni parziali' }));
      expect(latest.roundsCompleted).toBe(1);
      expect(latest.partialReps).toBe(1);

      // Pausa preserva stato e blocca ancora cambio cap
      act(() => {
        vi.advanceTimersByTime(100_000);
      });
      fireEvent.click(screen.getByRole('button', { name: /Pausa/i }));
      expect(root.getAttribute('data-execution-phase')).toBe('paused');
      expect(screen.getByRole('button', { name: "10'" })).toBeDisabled();
      expect(screen.getByRole('button', { name: /\+1 Giro Completo/i })).not.toBeDisabled();

      // Ripresa fino a scadenza
      fireEvent.click(screen.getByRole('button', { name: /Avvia AMRAP/i }));
      act(() => {
        vi.advanceTimersByTime(200_000);
      });
      expect(root.getAttribute('data-execution-phase')).toBe('completed');
      expect(screen.getByRole('button', { name: /\+1 Giro Completo/i })).toBeDisabled();
      expect(screen.getByRole('button', { name: /Correggi Giro \(-1\)/i })).toBeDisabled();
      expect(screen.getByRole('button', { name: 'Aumenta ripetizioni parziali' })).toBeDisabled();
      expect(screen.getByRole('button', { name: 'Diminuisci ripetizioni parziali' })).toBeDisabled();
      expect(screen.getByRole('button', { name: "10'" })).toBeDisabled();
    });

    it('blocca modifiche punteggio dopo conferma manuale su AMRAP scaduto senza lavoro', () => {
      let latest = makeLog({
        type: 'amrap',
        timeCapSec: 300,
        elapsedTimeSec: 300,
        roundsCompleted: 0,
        partialReps: 0
      });

      const { container } = render(
        <ControlledMetcon initial={latest} onStateChange={next => { latest = next; }} />
      );
      const root = container.querySelector('[data-execution-phase]')!;
      expect(root.getAttribute('data-execution-phase')).toBe('expired');
      expect(screen.getByRole('button', { name: /\+1 Giro Completo/i })).toBeDisabled();

      fireEvent.click(screen.getByRole('button', { name: 'Conferma completamento' }));
      expect(root.getAttribute('data-execution-phase')).toBe('completed');
      expect(root.getAttribute('data-evidence-kind')).toBe('user_confirmed');
      expect(screen.getByRole('button', { name: /\+1 Giro Completo/i })).toBeDisabled();
      expect(screen.getByRole('button', { name: 'Aumenta ripetizioni parziali' })).toBeDisabled();
      expect(screen.queryByRole('button', { name: 'Conferma completamento' })).not.toBeInTheDocument();
    });
  });

  describe('3. EMOM — Skip sicuro, fine ultimo intervallo, blocco controlli strutturali e anti doppio-avanzamento', () => {
    it('disabilita Skip prima dell’avvio, avanza coerentemente durante esecuzione, chiude a 0:00 sull’ultimo intervallo e disabilita Skip/Avvia dopo fine', () => {
      let latest = makeLog({
        type: 'emom',
        emomMode: 'all_movements',
        emomIntervalSec: 30,
        targetRounds: 2,
        elapsedTimeSec: 0
      });

      const { container } = render(
        <ControlledMetcon initial={latest} onStateChange={next => { latest = next; }} />
      );
      const root = container.querySelector('[data-execution-phase]')!;
      expect(root.getAttribute('data-execution-phase')).toBe('not_started');

      const skipBtn = screen.getByRole('button', { name: 'Salta al prossimo intervallo EMOM' });
      expect(skipBtn).toBeDisabled();
      fireEvent.click(skipBtn);
      expect(latest.elapsedTimeSec).toBe(0);

      // Controlli strutturali modificabili prima dell'avvio
      expect(screen.getByRole('button', { name: '60s'.replace('60s', '1 Min (60s)') })).not.toBeDisabled();
      expect(screen.getByRole('button', { name: 'Aumenta rotazioni EMOM' })).not.toBeDisabled();

      // Avvio
      fireEvent.click(screen.getByRole('button', { name: /Avvia Timer EMOM/i }));
      expect(root.getAttribute('data-execution-phase')).toBe('running');
      expect(screen.getByRole('button', { name: '1 Min (60s)' })).toBeDisabled();
      expect(screen.getByRole('button', { name: 'Aumenta rotazioni EMOM' })).toBeDisabled();
      expect(screen.getByRole('button', { name: 'Diminuisci rotazioni EMOM' })).toBeDisabled();

      // Skip intervallo 1 -> intervallo 2 (30s trascorsi, 30s restanti)
      expect(skipBtn).not.toBeDisabled();
      fireEvent.click(skipBtn);
      expect(latest.elapsedTimeSec).toBe(30);
      expect(screen.getByText('Intervallo 2 di 2')).toBeInTheDocument();
      expect(screen.getByText('30s', { selector: 'div' })).toBeInTheDocument();

      // Skip ultimo intervallo -> 60s trascorsi, 0s restanti, terminato e bottoni disabilitati
      fireEvent.click(skipBtn);
      expect(latest.elapsedTimeSec).toBe(60);
      expect(latest.activeTimerStartedAt).toBeUndefined();
      expect(latest.completionRecord?.timerOutcome).toBe('protocol_finished');
      expect(root.getAttribute('data-execution-phase')).toBe('expired');
      expect(screen.getByText('0s', { selector: 'div' })).toBeInTheDocument();
      expect(skipBtn).toBeDisabled();
      expect(screen.getByRole('button', { name: /Avvia Timer EMOM/i })).toBeDisabled();
    });

    it('impedisce doppio avanzamento quando un tick supera il confine intervallo in concomitanza con Skip', () => {
      const emomRunning = makeLog({
        type: 'emom',
        emomMode: 'all_movements',
        emomIntervalSec: 30,
        targetRounds: 3,
        elapsedTimeSec: 0,
        activeTimerStartedAt: BASE_TIME,
        executionStatus: 'started'
      });

      // L'utente era fermo visivamente sull'intervallo 0 (t=29.5s)
      const renderedIntervalIdx = 0;
      expect(resolveEmomSkipTransition(emomRunning, BASE_TIME + 29_500, renderedIntervalIdx)).toEqual({
        currentIntervalIdx: 0,
        nextIntervalStartSec: 30,
        reachedEnd: false
      });

      // Un tick del timer porta l'orologio a t=30.0s (già intervallo 1!) nello stesso istante di Skip
      const concurrentTickResult = resolveEmomSkipTransition(
        emomRunning,
        BASE_TIME + 30_000,
        renderedIntervalIdx
      );
      expect(concurrentTickResult).toBeNull();
    });
  });

  describe('4. Tabata, Rounds Cap, Interval e Free — protezione stati terminali e interrotti', () => {
    it('Tabata blocca azioni incompatibili dopo completamento/interruzione', () => {
      const tabataExpired = makeLog({
        type: 'tabata',
        targetRounds: 2,
        elapsedTimeSec: 60
      });
      const gExpired = resolveMetconExecutionGuards(tabataExpired, BASE_TIME);
      expect(gExpired.phase).toBe('expired');
      expect(gExpired.canToggleTimer).toBe(false);

      render(<ControlledMetcon initial={tabataExpired} />);
      expect(screen.getByRole('button', { name: /^Avvia$/i })).toBeDisabled();

      const tabataInterrupted = makeLog({
        type: 'tabata',
        targetRounds: 4,
        elapsedTimeSec: 30,
        executionStatus: 'started',
        completionRecord: {
          timerOutcome: 'interrupted',
          completionState: 'unverified',
          evidenceKind: 'insufficient_evidence',
          manualConfirmationApplied: false
        }
      });
      const gInt = resolveMetconExecutionGuards(tabataInterrupted, BASE_TIME);
      expect(gInt.phase).toBe('interrupted');
      expect(gInt.canToggleTimer).toBe(false);
    });

    it('Rounds Cap blocca scoring pre-avvio e dopo interruzione preservando il risultato parziale', () => {
      let latest = makeLog({
        type: 'rounds_cap',
        targetRounds: 4,
        timeCapSec: 300
      });

      const { container } = render(
        <ControlledMetcon initial={latest} onStateChange={next => { latest = next; }} />
      );
      const root = container.querySelector('[data-execution-phase]')!;
      expect(screen.getByRole('button', { name: /\+1 Giro Completo/i })).toBeDisabled();

      fireEvent.click(screen.getByRole('button', { name: /Avvia Rounds Cap/i }));
      act(() => {
        vi.advanceTimersByTime(45_000);
      });
      fireEvent.click(screen.getByRole('button', { name: /\+1 Giro Completo/i }));
      expect(latest.roundsCompleted).toBe(1);

      fireEvent.click(screen.getByRole('button', { name: /Pausa/i }));
      fireEvent.click(screen.getByRole('button', { name: 'Interrompi' }));

      expect(root.getAttribute('data-execution-phase')).toBe('interrupted');
      expect(latest.roundsCompleted).toBe(1);
      expect(screen.getByRole('button', { name: /Avvia Rounds Cap/i })).toBeDisabled();
      expect(screen.getByRole('button', { name: /\+1 Giro Completo/i })).toBeDisabled();
      expect(screen.getByRole('button', { name: /Correggi Giro \(-1\)/i })).toBeDisabled();
      expect(screen.getByRole('button', { name: 'Aumenta ripetizioni parziali' })).toBeDisabled();
      expect(screen.getByRole('button', { name: 'Diminuisci ripetizioni parziali' })).toBeDisabled();
    });

    it('Free blocca ripresa dopo interruzione preservando il tempo trascorso', () => {
      let latest = makeLog({
        type: 'free',
        elapsedTimeSec: 0
      });

      const { container } = render(
        <ControlledMetcon initial={latest} onStateChange={next => { latest = next; }} />
      );
      const root = container.querySelector('[data-execution-phase]')!;

      fireEvent.click(screen.getByRole('button', { name: /^Avvia$/i }));
      act(() => {
        vi.advanceTimersByTime(12_000);
      });
      fireEvent.click(screen.getByRole('button', { name: /Pausa/i }));
      fireEvent.click(screen.getByRole('button', { name: 'Interrompi' }));

      expect(root.getAttribute('data-execution-phase')).toBe('interrupted');
      expect(latest.elapsedTimeSec).toBe(12);
      expect(screen.getByRole('button', { name: /^Avvia$/i })).toBeDisabled();
    });

    it('Interval blocca skip pre-avvio su stazione a tempo e blocca azioni dopo interruzione', () => {
      const seq: MetconIntervalSequenceSpec = {
        repeatMode: 'full_sequence',
        rounds: 1,
        restMode: 'none',
        stations: [
          {
            id: 's1',
            order: 0,
            label: 'Row',
            completionTrigger: 'duration',
            workSec: 30,
            movements: [{ name: 'Row', repsOrDist: '30s' }]
          },
          {
            id: 's2',
            order: 1,
            label: 'Burpee',
            completionTrigger: 'prescription',
            movements: [{ name: 'Burpee', repsOrDist: '10 reps' }]
          }
        ]
      };
      const planRes = buildIntervalExecutionPlan(seq);
      expect(planRes.ok).toBe(true);
      if (!planRes.ok) return;
      const initialState = createInitialIntervalExecutionState(planRes.value);

      const notStarted = makeLog({
        type: 'interval',
        intervalSequence: seq,
        intervalState: initialState
      });
      const gNotStarted = resolveMetconExecutionGuards(notStarted, BASE_TIME);
      expect(gNotStarted.phase).toBe('not_started');
      expect(gNotStarted.canSkipIntervalStep).toBe(false);
      expect(gNotStarted.canStartOrResume).toBe(true);

      const interrupted = makeLog({
        type: 'interval',
        intervalSequence: seq,
        intervalState: initialState,
        elapsedTimeSec: 10,
        executionStatus: 'started',
        completionRecord: {
          timerOutcome: 'interrupted',
          completionState: 'partial',
          evidenceKind: 'objective_incomplete',
          manualConfirmationApplied: false
        }
      });
      const gInterrupted = resolveMetconExecutionGuards(interrupted, BASE_TIME);
      expect(gInterrupted.phase).toBe('interrupted');
      expect(gInterrupted.canToggleTimer).toBe(false);
      expect(gInterrupted.canSkipIntervalStep).toBe(false);
      expect(gInterrupted.canConfirmIntervalStation).toBe(false);
    });
  });
});
