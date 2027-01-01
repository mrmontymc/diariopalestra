// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import type {
  MetconMovementItem,
  MetconResultLog
} from '../types/workout';
import type {
  MetconIntervalExecutionState,
  MetconIntervalSequenceSpec
} from '../types/metconDomain';
import {
  advanceIntervalStateByTime,
  buildIntervalExecutionPlan,
  confirmPrescriptionStation,
  createInitialIntervalExecutionState,
  pauseIntervalState,
  resetIntervalState,
  startOrResumeIntervalState
} from '../utils/intervalEngine';
import {
  hasMetconExecutionEvidence
} from '../utils/metconContextLifecycle';
import {
  hasStructuralDraftChange
} from '../utils/metconWorkspaceState';
import {
  applyExecutedSessionMetcon,
  applyStandaloneMetcon
} from '../utils/metconWorkspaceAdapter';
import {
  computeDraftForProtocolChange,
  getDefaultTitleForProtocol
} from '../components/metconWorkspace/metconEditorUtils';
import {
  getEffectiveMetconTimeCapSec,
  resolveMetconElapsedSec,
  resolveMetconExecutionStatus
} from '../utils/calorieCalculator';

function makeMovement(overrides: Partial<MetconMovementItem> = {}): MetconMovementItem {
  return {
    variantId: 'burpee',
    name: 'Burpee',
    repsOrDist: '10 rip',
    prescriptionUnit: 'ripetizioni',
    repsNum: 10,
    ...overrides
  };
}

function makeTimedIntervalSequence(): MetconIntervalSequenceSpec {
  return {
    repeatMode: 'full_sequence',
    rounds: 3,
    restMode: 'after_each_station',
    stations: [
      {
        id: 'st_1',
        order: 0,
        label: 'Stazione 1',
        completionTrigger: 'duration',
        workSec: 40,
        restAfterSec: 20,
        movements: [makeMovement({ name: 'Vogatore', repsOrDist: '40s', durationSec: 40 })]
      }
    ]
  };
}

function makeCompletedTabata(): MetconResultLog {
  return {
    title: 'Tabata Personalizzato',
    type: 'tabata',
    movements: [makeMovement({ name: 'Air Squat' })],
    roundsCompleted: 8,
    partialReps: 0,
    elapsedTimeSec: 30, // completed at 0:30 (e.g. truncated or single-cycle test)
    sensations: 'Completato a 0:30, ottima intensità',
    instructions: '20s lavoro, 10s recupero',
    targetRounds: 8,
    timeCapSec: 240,
    executionStatus: 'completed',
    finishedBeforeCap: false,
    completionRecord: {
      timerOutcome: 'protocol_finished',
      completionState: 'completed',
      evidenceKind: 'objective_complete',
      manualConfirmationApplied: false,
      roundsCompleted: 8,
      partialReps: 0
    }
  };
}

function makeExpiredAmrap(): MetconResultLog {
  return {
    title: 'AMRAP 10 Min',
    type: 'amrap',
    movements: [makeMovement({ name: 'Pull-up' }), makeMovement({ name: 'Push-up' })],
    roundsCompleted: 2,
    partialReps: 4,
    elapsedTimeSec: 600,
    timeCapSec: 600,
    sensations: 'Cap raggiunto, punteggio 2+4',
    executionStatus: 'completed',
    finishedBeforeCap: false,
    completionRecord: {
      timerOutcome: 'protocol_finished',
      completionState: 'completed',
      evidenceKind: 'objective_complete',
      manualConfirmationApplied: false,
      roundsCompleted: 2,
      partialReps: 4
    }
  };
}

function makeInterruptedRoundsCap(): MetconResultLog {
  return {
    title: 'Giri a tempo',
    type: 'rounds_cap',
    movements: [makeMovement()],
    roundsCompleted: 0,
    partialReps: 2,
    elapsedTimeSec: 5,
    timeCapSec: 600,
    targetRounds: 3,
    sensations: 'Interrotto per dolore alla spalla',
    executionStatus: 'started',
    finishedBeforeCap: false,
    completionRecord: {
      timerOutcome: 'interrupted',
      completionState: 'partial',
      evidenceKind: 'objective_incomplete',
      manualConfirmationApplied: false,
      roundsCompleted: 0,
      partialReps: 2
    }
  };
}

describe('IRONTRACK / METCON — FASE 1: Reset atomico alla riconfigurazione', () => {
  describe('1. Riproduzione e risoluzione dei 5 bug specificati', () => {
    it('Bug 1: Tabata completato a 0:30 → AMRAP: azzera 0:30, punteggio e note', () => {
      const tabata = makeCompletedTabata();
      expect(tabata.elapsedTimeSec).toBe(30);
      expect(hasMetconExecutionEvidence(tabata)).toBe(true);

      // Draft transition
      const amrapDraft = computeDraftForProtocolChange(tabata, 'amrap');
      expect(amrapDraft.type).toBe('amrap');
      expect(amrapDraft.elapsedTimeSec).toBe(0);
      expect(amrapDraft.roundsCompleted).toBe(0);
      expect(amrapDraft.partialReps).toBe(0);
      expect(amrapDraft.sensations).toBe('');
      expect(amrapDraft.completionRecord).toBeUndefined();
      expect(amrapDraft.executionStatus).toBe('planned');
      expect(amrapDraft.timeCapSec).toBe(480);
      expect(amrapDraft.targetRounds).toBeUndefined();
      expect(amrapDraft.title).toBe(getDefaultTitleForProtocol('amrap'));

      // Adapter application to active session
      const updateActiveSessionMetcon = vi.fn();
      const res = applyExecutedSessionMetcon({
        currentSessionMetcon: tabata,
        draft: amrapDraft,
        sourceAction: 'edit',
        draftOrigin: 'existing',
        confirmOverwriteExecutionEvidence: true,
        callbacks: { updateActiveSessionMetcon }
      });

      expect(res.ok).toBe(true);
      expect(updateActiveSessionMetcon).toHaveBeenCalledTimes(1);
      const applied = updateActiveSessionMetcon.mock.calls[0][0] as MetconResultLog;

      expect(applied.type).toBe('amrap');
      expect(applied.elapsedTimeSec).toBe(0);
      expect(applied.roundsCompleted).toBe(0);
      expect(applied.partialReps).toBe(0);
      expect(applied.sensations).toBe('');
      expect(applied.completionRecord).toBeUndefined();
      expect(applied.activeTimerStartedAt).toBeUndefined();
      expect(applied.executionStatus).toBe('planned');
      expect(applied.timeCapSec).toBe(480);
      expect(applied.targetRounds).toBeUndefined();
      expect(resolveMetconExecutionStatus(applied)).toBe('planned');
    });

    it('Bug 2: Tabata completato a 0:30 → For Time: azzera tempo e note', () => {
      const tabata = makeCompletedTabata();

      const ftDraft = computeDraftForProtocolChange(tabata, 'for_time');
      expect(ftDraft.type).toBe('for_time');
      expect(ftDraft.elapsedTimeSec).toBe(0);
      expect(ftDraft.sensations).toBe('');
      expect(ftDraft.targetRounds).toBe(3);

      const updateActiveSessionMetcon = vi.fn();
      const res = applyExecutedSessionMetcon({
        currentSessionMetcon: tabata,
        draft: ftDraft,
        sourceAction: 'edit',
        draftOrigin: 'existing',
        confirmOverwriteExecutionEvidence: true,
        callbacks: { updateActiveSessionMetcon }
      });

      expect(res.ok).toBe(true);
      const applied = updateActiveSessionMetcon.mock.calls[0][0] as MetconResultLog;
      expect(applied.type).toBe('for_time');
      expect(applied.elapsedTimeSec).toBe(0);
      expect(applied.roundsCompleted).toBe(0);
      expect(applied.sensations).toBe('');
      expect(applied.completionRecord).toBeUndefined();
      expect(applied.executionStatus).toBe('planned');
      expect(applied.finishedBeforeCap).toBe(false);
      expect(resolveMetconExecutionStatus(applied)).toBe('planned');
    });

    it('Bug 3: Tabata completato a 0:30 → EMOM 30 secondi × 1: nasce a 0:00 e NON terminato', () => {
      const tabata = makeCompletedTabata();

      const emomDraft = computeDraftForProtocolChange(tabata, 'emom');
      // Set 1 round of 30 seconds
      emomDraft.targetRounds = 1;
      emomDraft.emomIntervalSec = 30;
      emomDraft.timeCapSec = 30; // 1 station * 1 round * 30s = 30s total duration

      expect(emomDraft.type).toBe('emom');
      expect(emomDraft.elapsedTimeSec).toBe(0);

      const updateActiveSessionMetcon = vi.fn();
      const res = applyExecutedSessionMetcon({
        currentSessionMetcon: tabata,
        draft: emomDraft,
        sourceAction: 'edit',
        draftOrigin: 'existing',
        confirmOverwriteExecutionEvidence: true,
        callbacks: { updateActiveSessionMetcon }
      });

      expect(res.ok).toBe(true);
      const applied = updateActiveSessionMetcon.mock.calls[0][0] as MetconResultLog;

      expect(applied.type).toBe('emom');
      expect(applied.elapsedTimeSec).toBe(0);
      expect(applied.timeCapSec).toBe(30);
      expect(applied.emomIntervalSec).toBe(30);
      expect(applied.targetRounds).toBe(1);
      expect(applied.completionRecord).toBeUndefined();
      expect(applied.executionStatus).toBe('planned');

      // CRITICAL: verify that EMOM does NOT spawn already finished!
      expect(resolveMetconExecutionStatus(applied)).toBe('planned');
      expect(resolveMetconElapsedSec(applied)).toBe(0);
      const remainingSec = getEffectiveMetconTimeCapSec(applied)! - resolveMetconElapsedSec(applied);
      expect(remainingSec).toBe(30); // full 30s remaining
    });

    it('Bug 4: AMRAP scaduto con punteggio 2+4 → Giri a tempo: azzera tempo, punteggio e stato', () => {
      const amrap = makeExpiredAmrap();
      expect(amrap.elapsedTimeSec).toBe(600);
      expect(amrap.roundsCompleted).toBe(2);
      expect(amrap.partialReps).toBe(4);

      const roundsCapDraft = computeDraftForProtocolChange(amrap, 'rounds_cap');
      expect(roundsCapDraft.type).toBe('rounds_cap');
      expect(roundsCapDraft.elapsedTimeSec).toBe(0);
      expect(roundsCapDraft.roundsCompleted).toBe(0);
      expect(roundsCapDraft.partialReps).toBe(0);
      expect(roundsCapDraft.sensations).toBe('');
      expect(roundsCapDraft.targetRounds).toBeUndefined();

      const updateActiveSessionMetcon = vi.fn();
      const res = applyExecutedSessionMetcon({
        currentSessionMetcon: amrap,
        draft: roundsCapDraft,
        sourceAction: 'edit',
        draftOrigin: 'existing',
        confirmOverwriteExecutionEvidence: true,
        callbacks: { updateActiveSessionMetcon }
      });

      expect(res.ok).toBe(true);
      const applied = updateActiveSessionMetcon.mock.calls[0][0] as MetconResultLog;

      expect(applied.type).toBe('rounds_cap');
      expect(applied.elapsedTimeSec).toBe(0);
      expect(applied.roundsCompleted).toBe(0);
      expect(applied.partialReps).toBe(0);
      expect(applied.completionRecord).toBeUndefined();
      expect(applied.executionStatus).toBe('planned');
      expect(resolveMetconExecutionStatus(applied)).toBe('planned');
    });

    it('Bug 5: Giri a tempo interrotto a 0:05 → Libero: azzera tempo e stato parziale', () => {
      const interrupted = makeInterruptedRoundsCap();
      expect(interrupted.elapsedTimeSec).toBe(5);
      expect(interrupted.completionRecord?.timerOutcome).toBe('interrupted');

      const freeDraft = computeDraftForProtocolChange(interrupted, 'free');
      expect(freeDraft.type).toBe('free');
      expect(freeDraft.elapsedTimeSec).toBe(0);
      expect(freeDraft.sensations).toBe('');
      expect(freeDraft.completionRecord).toBeUndefined();
      expect(freeDraft.timeCapSec).toBeUndefined();
      expect(freeDraft.targetRounds).toBeUndefined();

      const updateActiveSessionMetcon = vi.fn();
      const res = applyExecutedSessionMetcon({
        currentSessionMetcon: interrupted,
        draft: freeDraft,
        sourceAction: 'edit',
        draftOrigin: 'existing',
        confirmOverwriteExecutionEvidence: true,
        callbacks: { updateActiveSessionMetcon }
      });

      expect(res.ok).toBe(true);
      const applied = updateActiveSessionMetcon.mock.calls[0][0] as MetconResultLog;

      expect(applied.type).toBe('free');
      expect(applied.elapsedTimeSec).toBe(0);
      expect(applied.roundsCompleted).toBe(0);
      expect(applied.partialReps).toBe(0);
      expect(applied.sensations).toBe('');
      expect(applied.completionRecord).toBeUndefined();
      expect(applied.timeCapSec).toBeUndefined();
      expect(applied.targetRounds).toBeUndefined();
      expect(applied.executionStatus).toBe('planned');
      expect(resolveMetconExecutionStatus(applied)).toBe('planned');
    });
  });

  describe('2. Transizioni inverse e tutti i formati', () => {
    it('For Time completato a 8:15 → Tabata: azzera tempo, configura 8 intervalli', () => {
      const forTime: MetconResultLog = {
        title: 'For Time 5 Rounds',
        type: 'for_time',
        movements: [makeMovement()],
        roundsCompleted: 5,
        partialReps: 0,
        elapsedTimeSec: 495,
        targetRounds: 5,
        finishedBeforeCap: true,
        sensations: 'Finito in 8:15',
        executionStatus: 'completed'
      };

      const tabataDraft = computeDraftForProtocolChange(forTime, 'tabata');
      expect(tabataDraft.type).toBe('tabata');
      expect(tabataDraft.elapsedTimeSec).toBe(0);
      expect(tabataDraft.targetRounds).toBe(8);
      expect(tabataDraft.timeCapSec).toBe(240);
      expect(tabataDraft.finishedBeforeCap).toBeUndefined();

      const update = vi.fn();
      const res = applyExecutedSessionMetcon({
        currentSessionMetcon: forTime,
        draft: tabataDraft,
        sourceAction: 'edit',
        draftOrigin: 'existing',
        confirmOverwriteExecutionEvidence: true,
        callbacks: { updateActiveSessionMetcon: update }
      });
      expect(res.ok).toBe(true);
      const applied = update.mock.calls[0][0] as MetconResultLog;
      expect(applied.type).toBe('tabata');
      expect(applied.elapsedTimeSec).toBe(0);
      expect(applied.finishedBeforeCap).toBeUndefined();
      expect(applied.executionStatus).toBe('planned');
    });

    it('EMOM completato a 12:00 → AMRAP: rimuove emomIntervalSec e emomMode, azzera tempo', () => {
      const emom: MetconResultLog = {
        title: 'EMOM 12 Min',
        type: 'emom',
        movements: [makeMovement()],
        roundsCompleted: 12,
        partialReps: 0,
        elapsedTimeSec: 720,
        timeCapSec: 720,
        emomIntervalSec: 60,
        emomMode: 'alternating_station',
        targetRounds: 12,
        sensations: 'Tutte le stazioni chiuse',
        executionStatus: 'completed'
      };

      const amrapDraft = computeDraftForProtocolChange(emom, 'amrap');
      expect(amrapDraft.type).toBe('amrap');
      expect(amrapDraft.emomIntervalSec).toBeUndefined();
      expect(amrapDraft.emomMode).toBeUndefined();
      expect(amrapDraft.elapsedTimeSec).toBe(0);

      const update = vi.fn();
      const res = applyExecutedSessionMetcon({
        currentSessionMetcon: emom,
        draft: amrapDraft,
        sourceAction: 'edit',
        draftOrigin: 'existing',
        confirmOverwriteExecutionEvidence: true,
        callbacks: { updateActiveSessionMetcon: update }
      });
      expect(res.ok).toBe(true);
      const applied = update.mock.calls[0][0] as MetconResultLog;
      expect(applied.type).toBe('amrap');
      expect(applied.emomIntervalSec).toBeUndefined();
      expect(applied.emomMode).toBeUndefined();
      expect(applied.elapsedTimeSec).toBe(0);
      expect(applied.executionStatus).toBe('planned');
    });

    it('Libero a 15:00 → Rounds Cap: azzera tempo e aggiunge cap/targetRounds', () => {
      const free: MetconResultLog = {
        title: 'Metcon Libero',
        type: 'free',
        movements: [makeMovement()],
        roundsCompleted: 0,
        partialReps: 0,
        elapsedTimeSec: 900,
        sensations: 'Circuito libero 15 min',
        executionStatus: 'started'
      };

      const roundsCapDraft = computeDraftForProtocolChange(free, 'rounds_cap');
      expect(roundsCapDraft.type).toBe('rounds_cap');
      expect(roundsCapDraft.elapsedTimeSec).toBe(0);
      expect(roundsCapDraft.targetRounds).toBeUndefined();
      expect(roundsCapDraft.timeCapSec).toBe(600);

      const update = vi.fn();
      const res = applyExecutedSessionMetcon({
        currentSessionMetcon: free,
        draft: roundsCapDraft,
        sourceAction: 'edit',
        draftOrigin: 'existing',
        confirmOverwriteExecutionEvidence: true,
        callbacks: { updateActiveSessionMetcon: update }
      });
      expect(res.ok).toBe(true);
      const applied = update.mock.calls[0][0] as MetconResultLog;
      expect(applied.elapsedTimeSec).toBe(0);
      expect(applied.targetRounds).toBeUndefined();
      expect(applied.timeCapSec).toBe(600);
      expect(applied.executionStatus).toBe('planned');
    });

    it('Rounds Cap completato → AMRAP: rimuove targetRounds e azzera punteggio', () => {
      const roundsCap: MetconResultLog = {
        title: 'Giri a tempo',
        type: 'rounds_cap',
        movements: [makeMovement()],
        roundsCompleted: 4,
        partialReps: 5,
        elapsedTimeSec: 600,
        timeCapSec: 600,
        targetRounds: 5,
        sensations: 'Quasi finito il 5° giro',
        executionStatus: 'completed'
      };

      const amrapDraft = computeDraftForProtocolChange(roundsCap, 'amrap');
      expect(amrapDraft.type).toBe('amrap');
      expect(amrapDraft.targetRounds).toBeUndefined();
      expect(amrapDraft.roundsCompleted).toBe(0);
      expect(amrapDraft.partialReps).toBe(0);
      expect(amrapDraft.elapsedTimeSec).toBe(0);
    });

    it('AMRAP a 5:00 → EMOM: calcola timeCapSec da timing, azzera tempo e round', () => {
      const amrap: MetconResultLog = {
        title: 'AMRAP 20 Min',
        type: 'amrap',
        movements: [makeMovement({ name: 'Push-up' }), makeMovement({ name: 'Sit-up' })],
        roundsCompleted: 3,
        partialReps: 8,
        elapsedTimeSec: 300,
        timeCapSec: 1200,
        sensations: 'In corso',
        executionStatus: 'started'
      };

      const emomDraft = computeDraftForProtocolChange(amrap, 'emom');
      expect(emomDraft.type).toBe('emom');
      expect(emomDraft.elapsedTimeSec).toBe(0);
      expect(emomDraft.roundsCompleted).toBe(0);
      expect(emomDraft.partialReps).toBe(0);
      expect(emomDraft.emomIntervalSec).toBe(60);
      expect(emomDraft.emomMode).toBe('alternating_station');
      // 2 movements * 3 rounds * 60s = 360s
      expect(emomDraft.timeCapSec).toBe(360);
    });

    it('Interval completato → AMRAP: rimuove intervalSequence e intervalState', () => {
      const intervalSeq = makeTimedIntervalSequence();
      const intervalMetcon: MetconResultLog = {
        title: 'Interval Test',
        type: 'interval',
        movements: intervalSeq.stations.flatMap(s => s.movements),
        roundsCompleted: 3,
        partialReps: 0,
        elapsedTimeSec: 180,
        sensations: 'Ottimo lavoro',
        intervalSequence: intervalSeq,
        intervalState: {
          currentRound: 3,
          currentStationId: 'st_1',
          currentStationOrder: 0,
          currentStationRepetition: 1,
          cursorIndex: 3,
          phase: 'completed',
          phaseRemainingSec: 0,
          phaseDurationSec: 40,
          stationResults: [
            {
              stepIndex: 0,
              stationId: 'st_1',
              stationOrder: 0,
              roundNumber: 1,
              stationRepetition: 1,
              totalStationRepetitions: 1,
              completionTrigger: 'duration',
              status: 'completed_by_timer',
              actualWorkSec: 40
            }
          ]
        },
        executionStatus: 'completed'
      };

      const amrapDraft: MetconResultLog = {
        title: 'Nuovo AMRAP',
        type: 'amrap',
        movements: [makeMovement()],
        roundsCompleted: 0,
        partialReps: 0,
        elapsedTimeSec: 0,
        sensations: '',
        timeCapSec: 600,
        executionStatus: 'planned'
      };

      const update = vi.fn();
      const res = applyExecutedSessionMetcon({
        currentSessionMetcon: intervalMetcon,
        draft: amrapDraft,
        sourceAction: 'replace',
        draftOrigin: 'generated',
        confirmOverwriteExecutionEvidence: true,
        callbacks: { updateActiveSessionMetcon: update }
      });
      expect(res.ok).toBe(true);
      const applied = update.mock.calls[0][0] as MetconResultLog;
      expect(applied.type).toBe('amrap');
      expect(applied.intervalSequence).toBeUndefined();
      expect(applied.intervalState).toBeUndefined();
      expect(applied.elapsedTimeSec).toBe(0);
      expect(applied.executionStatus).toBe('planned');
    });
  });

  describe('3. Protezione evidenze e conferma utente', () => {
    it('richiede conferma esplicita quando la seduta attiva ha dati di esecuzione e si cambia configurazione', () => {
      const activeMetcon = makeCompletedTabata();
      const newDraft = computeDraftForProtocolChange(activeMetcon, 'amrap');

      const update = vi.fn();
      // Without confirmation
      const blocked = applyExecutedSessionMetcon({
        currentSessionMetcon: activeMetcon,
        draft: newDraft,
        sourceAction: 'edit',
        draftOrigin: 'existing',
        confirmOverwriteExecutionEvidence: false,
        callbacks: { updateActiveSessionMetcon: update }
      });

      expect(blocked.ok).toBe(false);
      if (!blocked.ok) {
        expect(blocked.code).toBe('execution_evidence_protected');
      }
      expect(update).not.toHaveBeenCalled();

      // With confirmation
      const confirmed = applyExecutedSessionMetcon({
        currentSessionMetcon: activeMetcon,
        draft: newDraft,
        sourceAction: 'edit',
        draftOrigin: 'existing',
        confirmOverwriteExecutionEvidence: true,
        callbacks: { updateActiveSessionMetcon: update }
      });

      expect(confirmed.ok).toBe(true);
      expect(update).toHaveBeenCalledTimes(1);
    });

    it('NON richiede conferma se la seduta attiva non ha dati di esecuzione (planned/idle a 0:00)', () => {
      const cleanSessionMetcon: MetconResultLog = {
        title: 'AMRAP Pianificato',
        type: 'amrap',
        movements: [makeMovement()],
        roundsCompleted: 0,
        partialReps: 0,
        elapsedTimeSec: 0,
        timeCapSec: 600,
        sensations: '',
        executionStatus: 'planned'
      };
      expect(hasMetconExecutionEvidence(cleanSessionMetcon)).toBe(false);

      const ftDraft = computeDraftForProtocolChange(cleanSessionMetcon, 'for_time');

      const update = vi.fn();
      // confirmOverwriteExecutionEvidence is false / undefined
      const res = applyExecutedSessionMetcon({
        currentSessionMetcon: cleanSessionMetcon,
        draft: ftDraft,
        sourceAction: 'edit',
        draftOrigin: 'existing',
        callbacks: { updateActiveSessionMetcon: update }
      });

      expect(res.ok).toBe(true);
      expect(update).toHaveBeenCalledTimes(1);
      const applied = update.mock.calls[0][0] as MetconResultLog;
      expect(applied.type).toBe('for_time');
      expect(applied.elapsedTimeSec).toBe(0);
      expect(applied.executionStatus).toBe('planned');
    });

    it('preserva i dati di esecuzione durante modifiche di soli metadati (titolo/note) sullo stesso workout', () => {
      const activeMetcon = makeExpiredAmrap();
      const metaOnlyDraft: MetconResultLog = {
        ...activeMetcon,
        title: 'AMRAP 10 Min - Ridenominato',
        instructions: 'Nuove istruzioni di coaching'
      };

      expect(hasStructuralDraftChange(activeMetcon, metaOnlyDraft)).toBe(false);

      const update = vi.fn();
      const res = applyExecutedSessionMetcon({
        currentSessionMetcon: activeMetcon,
        draft: metaOnlyDraft,
        sourceAction: 'edit',
        draftOrigin: 'existing',
        callbacks: { updateActiveSessionMetcon: update }
      });

      expect(res.ok).toBe(true);
      expect(update).toHaveBeenCalledTimes(1);
      const applied = update.mock.calls[0][0] as MetconResultLog;
      expect(applied.title).toBe('AMRAP 10 Min - Ridenominato');
      expect(applied.instructions).toBe('Nuove istruzioni di coaching');
      // Preserved execution fields!
      expect(applied.elapsedTimeSec).toBe(600);
      expect(applied.roundsCompleted).toBe(2);
      expect(applied.partialReps).toBe(4);
      expect(applied.sensations).toBe('Cap raggiunto, punteggio 2+4');
      expect(applied.completionRecord).toEqual(activeMetcon.completionRecord);
    });
  });

  describe('4. Avvio timer da zero sul nuovo formato', () => {
    it('garantisce che applyStandaloneMetcon inizializzi payload a 0:00 e planned', () => {
      const draftWithStaleNumbers: MetconResultLog = {
        title: 'Nuovo WOD',
        type: 'amrap',
        movements: [makeMovement()],
        roundsCompleted: 10,
        partialReps: 5,
        elapsedTimeSec: 1200,
        timeCapSec: 600,
        sensations: 'Vecchie note',
        executionStatus: 'completed'
      };

      const startWorkout = vi.fn();
      const res = applyStandaloneMetcon({
        draft: draftWithStaleNumbers,
        draftOrigin: 'wod_catalog',
        hasStructuralManualEdits: false,
        callbacks: { startMetconWorkout: startWorkout }
      });

      expect(res.ok).toBe(true);
      expect(startWorkout).toHaveBeenCalledTimes(1);
      const payload = startWorkout.mock.calls[0][0] as MetconResultLog;
      expect(payload.elapsedTimeSec).toBe(0);
      expect(payload.roundsCompleted).toBe(0);
      expect(payload.partialReps).toBe(0);
      expect(payload.activeTimerStartedAt).toBeUndefined();
      expect(payload.completionRecord).toBeUndefined();
      expect(payload.executionStatus).toBe('planned');
    });

    it('quando il timer viene simulato dopo il reset atomico, incrementa da 0:00', () => {
      const tabata = makeCompletedTabata();
      const amrapDraft = computeDraftForProtocolChange(tabata, 'amrap');

      const update = vi.fn();
      applyExecutedSessionMetcon({
        currentSessionMetcon: tabata,
        draft: amrapDraft,
        sourceAction: 'edit',
        draftOrigin: 'existing',
        confirmOverwriteExecutionEvidence: true,
        callbacks: { updateActiveSessionMetcon: update }
      });

      const applied = update.mock.calls[0][0] as MetconResultLog;
      expect(applied.elapsedTimeSec).toBe(0);

      // Simulate starting the timer 10 seconds later
      const startTime = Date.now();
      const runningMetcon: MetconResultLog = {
        ...applied,
        activeTimerStartedAt: startTime,
        executionStatus: 'started'
      };

      // 10 seconds elapsed
      const now10s = startTime + 10_000;
      const elapsed = resolveMetconElapsedSec(runningMetcon, now10s);
      expect(elapsed).toBe(10); // strictly 10 seconds, not 40 seconds (30 + 10)!

      const remaining = getEffectiveMetconTimeCapSec(runningMetcon)! - elapsed;
      expect(remaining).toBe(470); // 480 - 10
    });
  });

  describe('5. Rilevamento evidenze e persistenza round-trip', () => {
    it('rileva correttamente evidenze di esecuzione da completionRecord e intervalState', () => {
      const notStartedRecord: MetconResultLog = {
        title: 'AMRAP Clean',
        type: 'amrap',
        movements: [makeMovement()],
        roundsCompleted: 0,
        partialReps: 0,
        elapsedTimeSec: 0,
        sensations: '',
        timeCapSec: 600,
        executionStatus: 'planned',
        completionRecord: {
          timerOutcome: 'not_started',
          completionState: 'unverified',
          evidenceKind: 'insufficient_evidence',
          manualConfirmationApplied: false,
          roundsCompleted: 0,
          partialReps: 0
        }
      };
      expect(hasMetconExecutionEvidence(notStartedRecord)).toBe(false);

      const interruptedRecord: MetconResultLog = {
        ...notStartedRecord,
        completionRecord: {
          timerOutcome: 'interrupted',
          completionState: 'partial',
          evidenceKind: 'objective_incomplete',
          manualConfirmationApplied: false,
          roundsCompleted: 0,
          partialReps: 0
        }
      };
      expect(hasMetconExecutionEvidence(interruptedRecord)).toBe(true);

      const intervalWithResults: MetconResultLog = {
        title: 'Interval Clean',
        type: 'interval',
        movements: [makeMovement()],
        roundsCompleted: 0,
        partialReps: 0,
        elapsedTimeSec: 0,
        sensations: '',
        executionStatus: 'planned',
        intervalState: {
          currentRound: 1,
          currentStationId: 'st_1',
          currentStationOrder: 0,
          currentStationRepetition: 1,
          cursorIndex: 0,
          phase: 'awaiting_prescription',
          phaseRemainingSec: null,
          phaseDurationSec: null,
          stationResults: [
            {
              stepIndex: 0,
              stationId: 'st_1',
              stationOrder: 0,
              roundNumber: 1,
              stationRepetition: 1,
              totalStationRepetitions: 1,
              completionTrigger: 'prescription',
              status: 'confirmed_manual'
            }
          ]
        }
      };
      expect(hasMetconExecutionEvidence(intervalWithResults)).toBe(true);
    });

    it('la serializzazione JSON dopo il reset atomico non resuscita campi stantii al reload', () => {
      const tabata = makeCompletedTabata();
      const emomDraft = computeDraftForProtocolChange(tabata, 'emom');
      emomDraft.targetRounds = 1;
      emomDraft.emomIntervalSec = 30;
      emomDraft.timeCapSec = 30;

      const update = vi.fn();
      const res = applyExecutedSessionMetcon({
        currentSessionMetcon: tabata,
        draft: emomDraft,
        sourceAction: 'replace',
        draftOrigin: 'existing',
        confirmOverwriteExecutionEvidence: true,
        callbacks: { updateActiveSessionMetcon: update }
      });

      expect(res.ok).toBe(true);
      const applied = update.mock.calls[0][0] as MetconResultLog;
      const rehydrated = JSON.parse(JSON.stringify(applied)) as MetconResultLog;

      expect(rehydrated.type).toBe('emom');
      expect(rehydrated.elapsedTimeSec).toBe(0);
      expect(rehydrated.roundsCompleted).toBe(0);
      expect(rehydrated.partialReps).toBe(0);
      expect(rehydrated.sensations).toBe('');
      expect(rehydrated.activeTimerStartedAt).toBeUndefined();
      expect(rehydrated.completionRecord).toBeUndefined();
      expect(rehydrated.finishedBeforeCap).toBeUndefined();
      expect(rehydrated.executionStatus).toBe('planned');
      expect(resolveMetconExecutionStatus(rehydrated)).toBe('planned');
      expect(resolveMetconElapsedSec(rehydrated)).toBe(0);
    });
  });

  describe('6. METCON-RESET-ATOMIC-1-R1: Evidenze di esecuzione INTERVAL (stato iniziale vs progresso reale)', () => {
    function makeValidTimedIntervalSequence(): MetconIntervalSequenceSpec {
      return {
        repeatMode: 'full_sequence',
        rounds: 3,
        restMode: 'after_each_station',
        stations: [
          {
            id: 'st_1',
            order: 0,
            label: 'Stazione 1',
            completionTrigger: 'duration',
            workSec: 40,
            restAfterSec: 20,
            movements: [
              makeMovement({
                variantId: 'vogatore_metcon',
                name: 'Vogatore',
                repsOrDist: '40s',
                prescriptionUnit: 'secondi',
                repsNum: undefined,
                durationSec: 40
              })
            ]
          }
        ]
      };
    }

    function makePrescriptionIntervalSequence(): MetconIntervalSequenceSpec {
      return {
        repeatMode: 'full_sequence',
        rounds: 2,
        restMode: 'after_each_station',
        stations: [
          {
            id: 'st_rx_1',
            order: 0,
            label: 'Stazione Rx',
            completionTrigger: 'prescription',
            restAfterSec: 15,
            movements: [makeMovement({ name: 'Burpee', repsOrDist: '10 rip', repsNum: 10 })]
          }
        ]
      };
    }

    function makeIntervalLog(
      seq: MetconIntervalSequenceSpec,
      intervalState: MetconIntervalExecutionState
    ): MetconResultLog {
      return {
        title: 'Interval Test',
        type: 'interval',
        movements: seq.stations.flatMap(s => s.movements),
        roundsCompleted: 0,
        partialReps: 0,
        elapsedTimeSec: 0,
        sensations: '',
        executionStatus: 'planned',
        intervalSequence: seq,
        intervalState
      };
    }

    function makeBuiltPlan(seq: MetconIntervalSequenceSpec) {
      const planRes = buildIntervalExecutionPlan(seq);
      if (!planRes.ok) {
        throw new Error(`Impossibile costruire il piano INTERVAL: ${planRes.error}`);
      }
      return planRes.value;
    }

    it('1. createInitialIntervalExecutionState() su sequenza temporizzata non produce evidenza', () => {
      const seq = makeValidTimedIntervalSequence();
      const plan = makeBuiltPlan(seq);
      const initialState = createInitialIntervalExecutionState(plan);

      expect(initialState.cursorIndex).toBe(0);
      expect(initialState.phase).toBe('work');
      expect(initialState.phaseStartedAtMs).toBeUndefined();
      expect(hasMetconExecutionEvidence(makeIntervalLog(seq, initialState))).toBe(false);
    });

    it('2. resetIntervalState() su sequenza temporizzata non produce evidenza', () => {
      const seq = makeValidTimedIntervalSequence();
      const resetState = resetIntervalState(seq);
      expect(resetState).not.toBeNull();

      expect(hasMetconExecutionEvidence(makeIntervalLog(seq, resetState!))).toBe(false);
    });

    it('3. stato iniziale con phase work, cursorIndex 0 e senza timestamp non produce evidenza', () => {
      const seq = makeValidTimedIntervalSequence();
      const plan = makeBuiltPlan(seq);
      const base = createInitialIntervalExecutionState(plan);
      const workInitial: MetconIntervalExecutionState = {
        ...base,
        phase: 'work',
        cursorIndex: 0,
        phaseDurationSec: 40,
        phaseRemainingSec: 40,
        phaseStartedAtMs: undefined,
        totalRestSecExecuted: 0
      };

      expect(hasMetconExecutionEvidence(makeIntervalLog(seq, workInitial))).toBe(false);
    });

    it('4. stato iniziale con phase rest, cursorIndex 0 e senza timestamp non produce evidenza', () => {
      const seq = makeValidTimedIntervalSequence();
      const plan = makeBuiltPlan(seq);
      const base = createInitialIntervalExecutionState(plan);
      const restInitial: MetconIntervalExecutionState = {
        ...base,
        phase: 'rest',
        cursorIndex: 0,
        phaseDurationSec: 20,
        phaseRemainingSec: 20,
        phaseStartedAtMs: undefined,
        totalRestSecExecuted: 0
      };

      expect(hasMetconExecutionEvidence(makeIntervalLog(seq, restInitial))).toBe(false);
    });

    it('5. stato iniziale con stationResults popolato ma tutte le stazioni pending non produce evidenza', () => {
      const seq = makeValidTimedIntervalSequence();
      const plan = makeBuiltPlan(seq);
      const initialState = createInitialIntervalExecutionState(plan);

      expect(initialState.stationResults.length).toBeGreaterThan(0);
      expect(initialState.stationResults.every(sr => sr.status === 'pending')).toBe(true);
      expect(hasMetconExecutionEvidence(makeIntervalLog(seq, initialState))).toBe(false);

      // Verifica anche che phaseStartedAtMs non valido (0, -1, NaN) non crei falsi positivi
      for (const badTs of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
        expect(
          hasMetconExecutionEvidence(
            makeIntervalLog(seq, { ...initialState, phaseStartedAtMs: badTs })
          )
        ).toBe(false);
      }

      // Verifica anche stato iniziale awaiting_prescription non avviato
      const rxSeq = makePrescriptionIntervalSequence();
      const rxInitial = createInitialIntervalExecutionState(makeBuiltPlan(rxSeq));
      expect(rxInitial.phase).toBe('awaiting_prescription');
      expect(hasMetconExecutionEvidence(makeIntervalLog(rxSeq, rxInitial))).toBe(false);
    });

    it('6. INTERVAL avviato con phaseStartedAtMs valido produce evidenza', () => {
      const seq = makeValidTimedIntervalSequence();
      const plan = makeBuiltPlan(seq);
      const initialState = createInitialIntervalExecutionState(plan);
      const startedState = startOrResumeIntervalState(plan, initialState, 1_700_000_000_000);

      expect(startedState.phaseStartedAtMs).toBe(1_700_000_000_000);
      expect(hasMetconExecutionEvidence(makeIntervalLog(seq, startedState))).toBe(true);
    });

    it('7. INTERVAL con cursorIndex > 0 produce evidenza', () => {
      const seq = makeValidTimedIntervalSequence();
      const plan = makeBuiltPlan(seq);
      const initialState = createInitialIntervalExecutionState(plan);
      const advancedCursorState: MetconIntervalExecutionState = {
        ...initialState,
        cursorIndex: 1,
        phase: 'rest',
        phaseDurationSec: 20,
        phaseRemainingSec: 20,
        phaseStartedAtMs: undefined
      };

      expect(hasMetconExecutionEvidence(makeIntervalLog(seq, advancedCursorState))).toBe(true);
    });

    it('8. INTERVAL con stazione completata manualmente (confirmed_manual) produce evidenza', () => {
      const seq = makePrescriptionIntervalSequence();
      const plan = makeBuiltPlan(seq);
      const initialState = createInitialIntervalExecutionState(plan);
      const confirmedState = confirmPrescriptionStation(
        plan,
        initialState,
        1_700_000_010_000,
        false
      );

      expect(confirmedState.stationResults[0].status).toBe('confirmed_manual');
      expect(hasMetconExecutionEvidence(makeIntervalLog(seq, confirmedState))).toBe(true);
    });

    it('9. INTERVAL con stazione completata dal timer (completed_by_timer) produce evidenza', () => {
      const seq = makeValidTimedIntervalSequence();
      const plan = makeBuiltPlan(seq);
      const startMs = 1_700_000_000_000;
      const startedState = startOrResumeIntervalState(
        plan,
        createInitialIntervalExecutionState(plan),
        startMs
      );
      const afterWork = advanceIntervalStateByTime(plan, startedState, startMs + 40_000);

      expect(afterWork.stationResults[0].status).toBe('completed_by_timer');
      expect(hasMetconExecutionEvidence(makeIntervalLog(seq, afterWork))).toBe(true);
    });

    it('10. INTERVAL completato (phase completed) produce evidenza', () => {
      const seq = makeValidTimedIntervalSequence();
      const plan = makeBuiltPlan(seq);
      const startMs = 1_700_000_000_000;
      const startedState = startOrResumeIntervalState(
        plan,
        createInitialIntervalExecutionState(plan),
        startMs
      );
      const completedState = advanceIntervalStateByTime(plan, startedState, startMs + 600_000);

      expect(completedState.phase).toBe('completed');
      expect(hasMetconExecutionEvidence(makeIntervalLog(seq, completedState))).toBe(true);
    });

    it('11. INTERVAL interrotto dopo progresso reale produce evidenza', () => {
      const seq = makeValidTimedIntervalSequence();
      const plan = makeBuiltPlan(seq);
      const startMs = 1_700_000_000_000;
      const startedState = startOrResumeIntervalState(
        plan,
        createInitialIntervalExecutionState(plan),
        startMs
      );
      const pausedState = pauseIntervalState(plan, startedState, startMs + 12_000);

      expect(pausedState.cursorIndex).toBe(0);
      expect(pausedState.phaseStartedAtMs).toBeUndefined();
      expect(pausedState.phaseRemainingSec).toBeLessThan(pausedState.phaseDurationSec!);
      expect(pausedState.stationResults.every(sr => sr.status === 'pending')).toBe(true);

      // Evidenza rilevata solo dal progresso parziale in pausa (phaseRemainingSec < phaseDurationSec)
      expect(hasMetconExecutionEvidence(makeIntervalLog(seq, pausedState))).toBe(true);

      // Evidenza rilevata anche con completionRecord interrupted
      const interruptedLog: MetconResultLog = {
        ...makeIntervalLog(seq, pausedState),
        completionRecord: {
          timerOutcome: 'interrupted',
          completionState: 'partial',
          evidenceKind: 'objective_incomplete',
          manualConfirmationApplied: false,
          roundsCompleted: 0,
          partialReps: 0
        }
      };
      expect(hasMetconExecutionEvidence(interruptedLog)).toBe(true);
    });

    it('rileva evidenza anche da totalRestSecExecuted, actualWorkSec e completedAtMs finiti e positivi', () => {
      const seq = makeValidTimedIntervalSequence();
      const base = createInitialIntervalExecutionState(makeBuiltPlan(seq));

      expect(
        hasMetconExecutionEvidence(
          makeIntervalLog(seq, { ...base, totalRestSecExecuted: 5 })
        )
      ).toBe(true);

      expect(
        hasMetconExecutionEvidence(
          makeIntervalLog(seq, {
            ...base,
            stationResults: base.stationResults.map((sr, i) =>
              i === 0 ? { ...sr, actualWorkSec: 15 } : sr
            )
          })
        )
      ).toBe(true);

      expect(
        hasMetconExecutionEvidence(
          makeIntervalLog(seq, {
            ...base,
            stationResults: base.stationResults.map((sr, i) =>
              i === 0 ? { ...sr, completedAtMs: 1_700_000_001_000 } : sr
            )
          })
        )
      ).toBe(true);
    });

    it('12. riconfigurare un INTERVAL iniziale mai avviato in AMRAP non restituisce execution_evidence_protected', () => {
      const seq = makeValidTimedIntervalSequence();
      const initialState = createInitialIntervalExecutionState(makeBuiltPlan(seq));
      const unstartedInterval = makeIntervalLog(seq, initialState);

      const amrapDraft: MetconResultLog = {
        title: 'Nuovo AMRAP',
        type: 'amrap',
        movements: [makeMovement()],
        roundsCompleted: 0,
        partialReps: 0,
        elapsedTimeSec: 0,
        sensations: '',
        timeCapSec: 600,
        executionStatus: 'planned'
      };

      const update = vi.fn();
      const res = applyExecutedSessionMetcon({
        currentSessionMetcon: unstartedInterval,
        draft: amrapDraft,
        sourceAction: 'replace',
        draftOrigin: 'generated',
        confirmOverwriteExecutionEvidence: false,
        callbacks: { updateActiveSessionMetcon: update }
      });

      expect(res.ok).toBe(true);
      expect(update).toHaveBeenCalledTimes(1);
      const applied = update.mock.calls[0][0] as MetconResultLog;
      expect(applied.type).toBe('amrap');
      expect(applied.elapsedTimeSec).toBe(0);
      expect(applied.executionStatus).toBe('planned');
      expect(applied.intervalSequence).toBeUndefined();
      expect(applied.intervalState).toBeUndefined();
    });

    it('13. riconfigurare un INTERVAL con progresso reale in AMRAP senza conferma restituisce execution_evidence_protected', () => {
      const seq = makeValidTimedIntervalSequence();
      const plan = makeBuiltPlan(seq);
      const startMs = 1_700_000_000_000;
      const startedState = startOrResumeIntervalState(
        plan,
        createInitialIntervalExecutionState(plan),
        startMs
      );
      const pausedWithProgress = pauseIntervalState(plan, startedState, startMs + 10_000);
      const activeInterval = makeIntervalLog(seq, pausedWithProgress);

      const amrapDraft: MetconResultLog = {
        title: 'Nuovo AMRAP',
        type: 'amrap',
        movements: [makeMovement()],
        roundsCompleted: 0,
        partialReps: 0,
        elapsedTimeSec: 0,
        sensations: '',
        timeCapSec: 600,
        executionStatus: 'planned'
      };

      const update = vi.fn();
      const res = applyExecutedSessionMetcon({
        currentSessionMetcon: activeInterval,
        draft: amrapDraft,
        sourceAction: 'replace',
        draftOrigin: 'generated',
        confirmOverwriteExecutionEvidence: false,
        callbacks: { updateActiveSessionMetcon: update }
      });

      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.code).toBe('execution_evidence_protected');
      }
      expect(update).not.toHaveBeenCalled();
    });

    it('14. riconfigurare un INTERVAL con progresso reale in AMRAP con conferma esplicita applica stato AMRAP pulito', () => {
      const seq = makeValidTimedIntervalSequence();
      const plan = makeBuiltPlan(seq);
      const startMs = 1_700_000_000_000;
      const startedState = startOrResumeIntervalState(
        plan,
        createInitialIntervalExecutionState(plan),
        startMs
      );
      const pausedWithProgress = pauseIntervalState(plan, startedState, startMs + 10_000);
      const activeInterval = makeIntervalLog(seq, pausedWithProgress);

      const amrapDraft: MetconResultLog = {
        title: 'Nuovo AMRAP',
        type: 'amrap',
        movements: [makeMovement()],
        roundsCompleted: 0,
        partialReps: 0,
        elapsedTimeSec: 0,
        sensations: '',
        timeCapSec: 600,
        executionStatus: 'planned'
      };

      const update = vi.fn();
      const res = applyExecutedSessionMetcon({
        currentSessionMetcon: activeInterval,
        draft: amrapDraft,
        sourceAction: 'replace',
        draftOrigin: 'generated',
        confirmOverwriteExecutionEvidence: true,
        callbacks: { updateActiveSessionMetcon: update }
      });

      expect(res.ok).toBe(true);
      expect(update).toHaveBeenCalledTimes(1);
      const applied = update.mock.calls[0][0] as MetconResultLog;
      expect(applied.type).toBe('amrap');
      expect(applied.elapsedTimeSec).toBe(0);
      expect(applied.roundsCompleted).toBe(0);
      expect(applied.partialReps).toBe(0);
      expect(applied.sensations).toBe('');
      expect(applied.executionStatus).toBe('planned');
      expect(applied.activeTimerStartedAt).toBeUndefined();
      expect(applied.completionRecord).toBeUndefined();
      expect(applied.finishedBeforeCap).toBeUndefined();
      expect(applied.intervalSequence).toBeUndefined();
      expect(applied.intervalState).toBeUndefined();
    });
  });
});
