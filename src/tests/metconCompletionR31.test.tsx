// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ThemeProvider } from '../context/ThemeContext';
import { ToastProvider } from '../context/ToastContext';
import { TabUiStateProvider } from '../context/TabUiStateContext';
import { WorkoutProvider } from '../context/WorkoutContext';
import { HeartRateProvider } from '../context/HeartRateContext';
import { MetconSection } from '../components/MetconSection';
import { MetconWorkspaceModal } from '../components/MetconWorkspaceModal';
import { resolveCompletionOutcome } from '../utils/metconDomainContracts';
import {
  DEFAULT_USER_PROFILE,
  deriveMetconTimerOutcome,
  isMetconExecutionCompleted,
  resolveMetconCompletionRecord,
  resolveMetconExecutionStatus
} from '../utils/calorieCalculator';
import {
  BACKUP_SCHEMA_VERSION,
  createBackupExport,
  validateAndParseBackup
} from '../utils/backupService';
import { DEFAULT_WEEKLY_ROUTINES } from '../data/defaultProgram';
import { INITIAL_EXERCISE_VARIANTS } from '../data/defaultVariants';
import { createMetconInventoryFromPreset } from '../utils/metconInventory';
import type { MetconResultLog, WorkoutSessionLog } from '../types/workout';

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

const makeLog = (overrides: Partial<MetconResultLog> = {}): MetconResultLog => ({
  title: 'Test R3.1',
  type: 'rounds_cap',
  movements: [
    { variantId: 'air_bike', name: 'Air Bike', repsOrDist: '12 cal', caloriesKcal: 12 },
    { variantId: 'kb_swing', name: 'KB Swing', repsOrDist: '15 rip' }
  ],
  roundsCompleted: 0,
  partialReps: 0,
  elapsedTimeSec: 0,
  sensations: '',
  ...overrides
});

describe('FASE M.4.3.4-R3.1 — Semantica Rounds Cap e validità conferma manuale', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    localStorage.clear();
  });

  // =========================================================================
  // VERIFICA A — Semantica Rounds Cap & separazione AMRAP
  // =========================================================================
  describe('A. Semantica Rounds Cap e separazione da AMRAP', () => {
    it('completes Rounds Cap when targetRounds is reached at cap or inside window (without stopping window early)', () => {
      const atCap = makeLog({
        type: 'rounds_cap',
        targetRounds: 3,
        timeCapSec: 600,
        elapsedTimeSec: 600,
        roundsCompleted: 3
      });
      expect(deriveMetconTimerOutcome(atCap)).toBe('protocol_finished');
      expect(resolveMetconCompletionRecord(atCap)).toMatchObject({
        timerOutcome: 'protocol_finished',
        completionState: 'completed',
        evidenceKind: 'objective_complete',
        roundsCompleted: 3,
        targetRounds: 3,
        manualConfirmationApplied: false
      });

      const beforeCap = makeLog({
        type: 'rounds_cap',
        targetRounds: 3,
        timeCapSec: 600,
        elapsedTimeSec: 250,
        roundsCompleted: 3
      });
      // Window stays active (countdown_window does not stop early) while objective completion is reached
      expect(isMetconExecutionCompleted(beforeCap)).toBe(false);
      expect(resolveMetconExecutionStatus(beforeCap)).toBe('started');
      expect(deriveMetconTimerOutcome(beforeCap)).toBe('running');
      expect(resolveMetconCompletionRecord(beforeCap)).toMatchObject({
        timerOutcome: 'running',
        completionState: 'completed',
        evidenceKind: 'objective_complete',
        roundsCompleted: 3,
        targetRounds: 3
      });
    });

    it('marks Rounds Cap time cap reached before target as partial / objective_incomplete and rejects manual confirmation', () => {
      const cappedWithWork = makeLog({
        type: 'rounds_cap',
        targetRounds: 3,
        timeCapSec: 600,
        elapsedTimeSec: 600,
        roundsCompleted: 1,
        partialReps: 5
      });
      expect(deriveMetconTimerOutcome(cappedWithWork)).toBe('time_cap_reached');
      expect(
        resolveMetconCompletionRecord(cappedWithWork, Date.now(), {
          userConfirmedComplete: true
        })
      ).toMatchObject({
        timerOutcome: 'time_cap_reached',
        completionState: 'partial',
        evidenceKind: 'objective_incomplete',
        roundsCompleted: 1,
        targetRounds: 3,
        partialReps: 5,
        finishedBeforeCap: false,
        manualConfirmationApplied: false
      });

      const cappedNoWork = makeLog({
        type: 'rounds_cap',
        targetRounds: 3,
        timeCapSec: 600,
        elapsedTimeSec: 600,
        roundsCompleted: 0,
        partialReps: 0
      });
      const noWorkRec = resolveMetconCompletionRecord(cappedNoWork);
      expect(noWorkRec.timerOutcome).toBe('time_cap_reached');
      expect(noWorkRec.completionState).toBe('partial');
      expect(noWorkRec.evidenceKind).toBe('objective_incomplete');
      expect(noWorkRec.completionState).not.toBe('completed');

      // Direct domain contract check: rounds_cap with protocol_finished + partial rounds still rejects completed
      const directContract = resolveCompletionOutcome({
        protocolKind: 'rounds_cap',
        timerOutcome: 'protocol_finished',
        targetRounds: 3,
        roundsCompleted: 1,
        partialReps: 8
      });
      expect(directContract.completionState).toBe('partial');
      expect(directContract.evidenceKind).toBe('objective_incomplete');

      // UI check: renders honest Time Cap banner with no confirm button
      render(
        <MetconSection
          metconLog={cappedWithWork}
          onUpdate={() => {}}
          onOpenCustomizer={() => {}}
        />
      );
      expect(screen.getByText('Time Cap raggiunto (10:00)')).toBeInTheDocument();
      expect(screen.getByText('1 di 3 giri completati + 5 reps')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Conferma completamento' })).not.toBeInTheDocument();
    });

    it('keeps Rounds Cap without targetRounds unverified even when positive work exists at cap', () => {
      const noTargetWithWork = makeLog({
        type: 'rounds_cap',
        targetRounds: undefined,
        timeCapSec: 600,
        elapsedTimeSec: 600,
        roundsCompleted: 2,
        partialReps: 4
      });
      expect(deriveMetconTimerOutcome(noTargetWithWork)).toBe('time_cap_reached');
      expect(resolveMetconCompletionRecord(noTargetWithWork)).toMatchObject({
        timerOutcome: 'time_cap_reached',
        completionState: 'unverified',
        evidenceKind: 'insufficient_evidence',
        manualConfirmationApplied: false
      });

      const directNoTarget = resolveCompletionOutcome({
        protocolKind: 'rounds_cap',
        timerOutcome: 'protocol_finished',
        roundsCompleted: 2,
        partialReps: 4
      });
      expect(directNoTarget.completionState).toBe('unverified');
      expect(directNoTarget.evidenceKind).toBe('insufficient_evidence');

      render(
        <MetconSection
          metconLog={noTargetWithWork}
          onUpdate={() => {}}
          onOpenCustomizer={() => {}}
        />
      );
      expect(
        screen.getByText('Finestra Rounds Cap terminata — target non definito (2 giri + 4 reps)')
      ).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Conferma completamento' })).toBeInTheDocument();
    });

    it('handles voluntary interruption for Rounds Cap with and without target evidence', () => {
      const interruptedPartial = makeLog({
        type: 'rounds_cap',
        targetRounds: 3,
        timeCapSec: 600,
        elapsedTimeSec: 210,
        roundsCompleted: 1,
        executionStatus: 'started',
        completionRecord: {
          timerOutcome: 'interrupted',
          completionState: 'partial',
          evidenceKind: 'objective_incomplete',
          manualConfirmationApplied: false
        }
      });
      expect(resolveMetconCompletionRecord(interruptedPartial)).toMatchObject({
        timerOutcome: 'interrupted',
        completionState: 'partial',
        evidenceKind: 'objective_incomplete'
      });

      const interruptedNoTarget = makeLog({
        type: 'rounds_cap',
        targetRounds: undefined,
        timeCapSec: 600,
        elapsedTimeSec: 210,
        roundsCompleted: 1,
        executionStatus: 'started',
        completionRecord: {
          timerOutcome: 'interrupted',
          completionState: 'unverified',
          evidenceKind: 'insufficient_evidence',
          manualConfirmationApplied: false
        }
      });
      expect(resolveMetconCompletionRecord(interruptedNoTarget)).toMatchObject({
        timerOutcome: 'interrupted',
        completionState: 'unverified',
        evidenceKind: 'insufficient_evidence'
      });
    });

    it('preserves AMRAP semantics: regular expiry with work completes; early interruption stays unverified', () => {
      const amrapFinished = makeLog({
        type: 'amrap',
        targetRounds: undefined,
        timeCapSec: 480,
        elapsedTimeSec: 480,
        roundsCompleted: 4,
        partialReps: 6
      });
      expect(deriveMetconTimerOutcome(amrapFinished)).toBe('protocol_finished');
      expect(resolveMetconCompletionRecord(amrapFinished)).toMatchObject({
        timerOutcome: 'protocol_finished',
        completionState: 'completed',
        evidenceKind: 'objective_complete'
      });

      const amrapInterrupted = makeLog({
        type: 'amrap',
        targetRounds: undefined,
        timeCapSec: 480,
        elapsedTimeSec: 240,
        roundsCompleted: 2,
        partialReps: 3,
        executionStatus: 'started',
        completionRecord: {
          timerOutcome: 'interrupted',
          completionState: 'unverified',
          evidenceKind: 'insufficient_evidence',
          manualConfirmationApplied: false
        }
      });
      expect(resolveMetconCompletionRecord(amrapInterrupted)).toMatchObject({
        timerOutcome: 'interrupted',
        completionState: 'unverified',
        evidenceKind: 'insufficient_evidence',
        manualConfirmationApplied: false
      });
    });
  });

  // =========================================================================
  // VERIFICA B — Validità e invalidazione della conferma manuale
  // =========================================================================
  describe('B. Validità e invalidazione della conferma manuale', () => {
    it('Scenario 1: valid manual confirmation stays valid when no work/structural data changes', () => {
      const base = makeLog({
        type: 'emom',
        targetRounds: 3,
        emomIntervalSec: 60,
        emomMode: 'all_movements',
        elapsedTimeSec: 180
      });
      const confirmed = resolveMetconCompletionRecord(base, Date.now(), {
        userConfirmedComplete: true
      });
      expect(confirmed).toMatchObject({
        timerOutcome: 'protocol_finished',
        completionState: 'completed',
        evidenceKind: 'user_confirmed',
        manualConfirmationApplied: true
      });

      const reRead = resolveMetconCompletionRecord({ ...base, completionRecord: confirmed });
      expect(reRead).toMatchObject({
        timerOutcome: 'protocol_finished',
        completionState: 'completed',
        evidenceKind: 'user_confirmed',
        manualConfirmationApplied: true
      });
    });

    it('Scenario 2 & 3: modifying roundsCompleted or partialReps invalidates prior manual confirmation (domain) and UI blocks post-confirmation scoring (Phase 2)', () => {
      const Controlled: React.FC<{ initial: MetconResultLog }> = ({ initial }) => {
        const [log, setLog] = React.useState(initial);
        return (
          <MetconSection
            metconLog={log}
            onUpdate={updater => setLog(prev => updater(prev))}
            onOpenCustomizer={() => {}}
          />
        );
      };

      // Scenario 2: Rounds Cap without target -> confirm -> scoring buttons are disabled in UI
      const roundsCapBase = makeLog({
        type: 'rounds_cap',
        targetRounds: undefined,
        timeCapSec: 600,
        elapsedTimeSec: 600,
        roundsCompleted: 0,
        partialReps: 0
      });
      const { container } = render(<Controlled initial={roundsCapBase} />);
      const root = () => container.querySelector('[data-timer-outcome]')!;
      fireEvent.click(screen.getByRole('button', { name: 'Conferma completamento' }));
      expect(root().getAttribute('data-evidence-kind')).toBe('user_confirmed');
      expect(root().getAttribute('data-execution-phase')).toBe('completed');

      expect(screen.getByRole('button', { name: /\+1 Giro Completo/i })).toBeDisabled();
      expect(screen.getByRole('button', { name: /Correggi Giro \(-1\)/i })).toBeDisabled();
      expect(screen.getByRole('button', { name: 'Aumenta ripetizioni parziali' })).toBeDisabled();
      expect(screen.getByRole('button', { name: 'Diminuisci ripetizioni parziali' })).toBeDisabled();
      fireEvent.click(screen.getByRole('button', { name: /\+1 Giro Completo/i }));
      expect(root().getAttribute('data-evidence-kind')).toBe('user_confirmed');

      // Domain-level invariant preserved: changing rounds/partialReps with reset confirmation re-evaluates to unverified
      const confirmedRoundsCap = resolveMetconCompletionRecord(roundsCapBase, Date.now(), {
        userConfirmedComplete: true
      });
      expect(confirmedRoundsCap.evidenceKind).toBe('user_confirmed');
      expect(
        resolveMetconCompletionRecord(
          { ...roundsCapBase, completionRecord: confirmedRoundsCap, roundsCompleted: 1 },
          Date.now(),
          { userConfirmedComplete: false }
        )
      ).toMatchObject({
        completionState: 'unverified',
        evidenceKind: 'insufficient_evidence'
      });
      expect(
        resolveMetconCompletionRecord(
          { ...roundsCapBase, completionRecord: confirmedRoundsCap, partialReps: 1 },
          Date.now(),
          { userConfirmedComplete: false }
        )
      ).toMatchObject({
        completionState: 'unverified',
        evidenceKind: 'insufficient_evidence'
      });

      cleanup();

      // Scenario 3b: AMRAP 0 work -> confirm (user_confirmed) -> UI blocks further score edits
      const amrapBase = makeLog({
        type: 'amrap',
        timeCapSec: 300,
        elapsedTimeSec: 300,
        roundsCompleted: 0,
        partialReps: 0
      });
      const amrapRender = render(<Controlled initial={amrapBase} />);
      const amrapRoot = () => amrapRender.container.querySelector('[data-timer-outcome]')!;
      fireEvent.click(screen.getByRole('button', { name: 'Conferma completamento' }));
      expect(amrapRoot().getAttribute('data-evidence-kind')).toBe('user_confirmed');
      expect(amrapRoot().getAttribute('data-execution-phase')).toBe('completed');

      expect(screen.getByRole('button', { name: /\+1 Giro Completo/i })).toBeDisabled();
      expect(screen.getByRole('button', { name: 'Aumenta ripetizioni parziali' })).toBeDisabled();

      // Domain-level invariant preserved: positive partialReps re-evaluates to objective_complete
      const confirmedAmrap = resolveMetconCompletionRecord(amrapBase, Date.now(), {
        userConfirmedComplete: true
      });
      expect(
        resolveMetconCompletionRecord(
          { ...amrapBase, completionRecord: confirmedAmrap, partialReps: 1 },
          Date.now(),
          { userConfirmedComplete: false }
        )
      ).toMatchObject({
        completionState: 'completed',
        evidenceKind: 'objective_complete'
      });
    });

    it('Scenario 4: structural edit in MetconWorkspaceModal invalidates manual confirmation', () => {
      const confirmedEmom = makeLog({
        type: 'emom',
        targetRounds: 3,
        emomIntervalSec: 60,
        emomMode: 'all_movements',
        elapsedTimeSec: 180,
        executionStatus: 'completed',
        completionRecord: {
          timerOutcome: 'protocol_finished',
          completionState: 'completed',
          evidenceKind: 'user_confirmed',
          manualConfirmationApplied: true
        }
      });

      const makeExecSession = (log: MetconResultLog) => ({
        id: 'sess_r31',
        routineId: 'r_r31',
        routineTitle: 'Seduta R3.1',
        date: '2026-10-30',
        startTime: 1_730_200_000_000,
        durationSec: 0,
        completed: false,
        exerciseLogs: [],
        metconLog: log,
        totalActualRestSec: 0,
        averageRestSec: 0,
        restPeriods: []
      });

      // 4a. Change targetRounds (3 -> 4)
      const onApplyRounds = vi.fn();
      renderWithProviders(
        <MetconWorkspaceModal
          isOpen
          contextMode="executed"
          session={makeExecSession(confirmedEmom)}
          existingMetcon={confirmedEmom}
          initialTab="edit"
          onClose={() => {}}
          onUpdateActiveSessionMetcon={onApplyRounds}
        />
      );
      const emomIntervalsInput = screen.getByLabelText('Numero di intervalli EMOM');
      fireEvent.change(emomIntervalsInput, { target: { value: '4' } });
      fireEvent.blur(emomIntervalsInput);
      fireEvent.click(screen.getByRole('button', { name: /Applica alla sessione/i }));
      expect(onApplyRounds).toHaveBeenCalledTimes(1);
      expect(onApplyRounds.mock.calls[0][0].completionRecord).toBeUndefined();

      cleanup();

      // 4b. Change movement prescription (repsOrDist)
      const onApplyMov = vi.fn();
      renderWithProviders(
        <MetconWorkspaceModal
          isOpen
          contextMode="executed"
          session={makeExecSession(confirmedEmom)}
          existingMetcon={confirmedEmom}
          initialTab="edit"
          onClose={() => {}}
          onUpdateActiveSessionMetcon={onApplyMov}
        />
      );
      const repsInputs = screen.getAllByDisplayValue('12 cal');
      fireEvent.change(repsInputs[0], { target: { value: '15 cal' } });
      fireEvent.click(screen.getByRole('button', { name: /Applica alla sessione/i }));
      expect(onApplyMov).toHaveBeenCalledTimes(1);
      expect(onApplyMov.mock.calls[0][0].completionRecord?.manualConfirmationApplied).toBe(false);
      expect(onApplyMov.mock.calls[0][0].completionRecord?.completionState).toBe('unverified');
    });

    it('Scenario 5: non-substantial descriptive edits preserve valid manual confirmation', () => {
      const confirmedEmom = makeLog({
        type: 'emom',
        targetRounds: 3,
        emomIntervalSec: 60,
        emomMode: 'all_movements',
        elapsedTimeSec: 180,
        executionStatus: 'completed',
        completionRecord: {
          timerOutcome: 'protocol_finished',
          completionState: 'completed',
          evidenceKind: 'user_confirmed',
          manualConfirmationApplied: true
        }
      });

      // 5a. Editing sensations in MetconSection keeps confirmation
      const Controlled: React.FC = () => {
        const [log, setLog] = React.useState(confirmedEmom);
        return (
          <MetconSection
            metconLog={log}
            onUpdate={updater => setLog(prev => updater(prev))}
            onOpenCustomizer={() => {}}
          />
        );
      };
      const { container } = render(<Controlled />);
      const input = screen.getByPlaceholderText(/Es\. 4 giri unbroken/i);
      fireEvent.change(input, { target: { value: 'Ottimo ritmo, RPE 8' } });
      expect(container.querySelector('[data-timer-outcome]')!.getAttribute('data-evidence-kind')).toBe(
        'user_confirmed'
      );

      cleanup();

      // 5b. Editing title in MetconWorkspaceModal keeps confirmation
      const onApplyTitle = vi.fn();
      renderWithProviders(
        <MetconWorkspaceModal
          isOpen
          contextMode="executed"
          session={{
            id: 'sess_r31_title',
            routineId: 'r_r31',
            routineTitle: 'Seduta R3.1',
            date: '2026-10-30',
            startTime: 1_730_200_000_000,
            durationSec: 0,
            completed: false,
            exerciseLogs: [],
            metconLog: confirmedEmom,
            totalActualRestSec: 0,
            averageRestSec: 0,
            restPeriods: []
          }}
          existingMetcon={confirmedEmom}
          initialTab="edit"
          onClose={() => {}}
          onUpdateActiveSessionMetcon={onApplyTitle}
        />
      );
      fireEvent.change(screen.getByTestId('workspace-editor-title'), {
        target: { value: 'Titolo Descrittivo Aggiornato' }
      });
      fireEvent.click(screen.getByRole('button', { name: /Applica alla sessione/i }));
      expect(onApplyTitle).toHaveBeenCalledTimes(1);
      expect(onApplyTitle.mock.calls[0][0].title).toBe('Titolo Descrittivo Aggiornato');
      expect(onApplyTitle.mock.calls[0][0].completionRecord).toEqual(confirmedEmom.completionRecord);
    });
  });

  // =========================================================================
  // Persistenza, backup & compatibilità record legacy
  // =========================================================================
  describe('Persistenza, backup e compatibilità record storici', () => {
    it('evaluates legacy rounds_cap logs without completionRecord accurately and preserves partial/user_confirmed records in backup v1', () => {
      const legacyPartial = makeLog({
        type: 'rounds_cap',
        targetRounds: 3,
        timeCapSec: 600,
        elapsedTimeSec: 600,
        roundsCompleted: 2
      });
      expect(legacyPartial.completionRecord).toBeUndefined();
      expect(resolveMetconCompletionRecord(legacyPartial)).toMatchObject({
        timerOutcome: 'time_cap_reached',
        completionState: 'partial',
        evidenceKind: 'objective_incomplete',
        targetRounds: 3,
        finishedBeforeCap: false
      });

      const sessionLog: WorkoutSessionLog = {
        id: 'sess_r31_backup',
        routineId: 'metcon_standalone',
        routineTitle: 'Rounds Cap Partial Test',
        date: '2026-12-26T12:00:00.000Z',
        startTime: 1766750400000,
        durationSec: 600,
        completed: true,
        exerciseLogs: [],
        totalActualRestSec: 0,
        averageRestSec: 0,
        restPeriods: [],
        metconLog: {
          ...legacyPartial,
          executionStatus: 'completed',
          completionRecord: resolveMetconCompletionRecord(legacyPartial)
        }
      };

      const exported = createBackupExport({
        routines: DEFAULT_WEEKLY_ROUTINES,
        variants: INITIAL_EXERCISE_VARIANTS,
        variantWeights: {},
        sessionLogs: [sessionLog],
        activeSession: null,
        userProfile: DEFAULT_USER_PROFILE,
        preferences: {
          uiTheme: 'dark',
          playedVolleyballFriday: false,
          prsResetAt: null,
          metconInventory: createMetconInventoryFromPreset('full_gym')
        },
        progressions: { activeProgression: null }
      });
      expect(exported.ok).toBe(true);
      if (!exported.ok) return;
      expect(exported.backup.schemaVersion).toBe(BACKUP_SCHEMA_VERSION);
      expect(BACKUP_SCHEMA_VERSION).toBe(2);

      const parsed = validateAndParseBackup(exported.json, {
        userProfile: DEFAULT_USER_PROFILE,
        uiTheme: 'dark',
        playedVolleyballFriday: false,
        prsResetAt: null
      });
      expect(parsed.ok).toBe(true);
      if (!parsed.ok) return;
      expect(parsed.payload.backup.data.sessionLogs[0].metconLog?.completionRecord).toEqual({
        timerOutcome: 'time_cap_reached',
        completionState: 'partial',
        evidenceKind: 'objective_incomplete',
        manualConfirmationApplied: false,
        roundsCompleted: 2,
        targetRounds: 3,
        partialReps: 0,
        finishedBeforeCap: false
      });
    });
  });
});
