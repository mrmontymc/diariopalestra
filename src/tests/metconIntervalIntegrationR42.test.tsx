// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  MetconIntervalExecutionState,
  MetconIntervalSequenceSpec,
} from '../types/metconDomain';
import type {
  MetconConfig,
  MetconResultLog,
  WorkoutRoutine,
  WorkoutSessionLog,
} from '../types/workout';
import {
  advanceIntervalStateByTimeWithElapsed,
  buildIntervalExecutionPlan,
  createInitialIntervalExecutionState,
} from '../utils/intervalEngine';
import {
  DEFAULT_USER_PROFILE,
  resolveMetconCompletionRecord,
  resolveMetconElapsedSec,
} from '../utils/calorieCalculator';
import {
  BACKUP_FORMAT,
  BACKUP_SCHEMA_VERSION,
  LEGACY_V1_BACKUP_SCHEMA_VERSION,
  createBackupExport,
  validateAndParseBackup,
} from '../utils/backupService';
import {
  areIntervalSequencesEqual,
  computeNextRoutineMetconForTypeChange,
  hasStructuralMetconConfigChange,
  RoutineEditorModal,
} from '../components/RoutineEditorModal';
import { MetconWorkspaceModal } from '../components/MetconWorkspaceModal';
import { MetconSection } from '../components/MetconSection';
import { WorkoutHistoryView } from '../components/WorkoutHistoryView';
import {
  buildWorkoutPdfReportData,
  generateWorkoutStatisticsPdf,
  isExecutedMetconLog,
} from '../utils/pdfExport';
import { DEFAULT_WEEKLY_ROUTINES } from '../data/defaultProgram';
import { INITIAL_EXERCISE_VARIANTS } from '../data/defaultVariants';
import { createMetconInventoryFromPreset } from '../utils/metconInventory';
import { STORAGE_KEYS } from '../utils/storagePersistence';
import { ThemeProvider } from '../context/ThemeContext';
import { ToastProvider } from '../context/ToastContext';
import { TabUiStateProvider } from '../context/TabUiStateContext';
import { WorkoutProvider, useWorkout } from '../context/WorkoutContext';
import { HeartRateProvider } from '../context/HeartRateContext';

const pdfMocks = vi.hoisted(() => ({
  textCalls: [] as string[],
}));

vi.mock('jspdf', () => {
  class MockJsPdf {
    internal = {
      pageSize: { getWidth: () => 210, getHeight: () => 297 },
      pages: [],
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
    save = vi.fn();
  }
  return { jsPDF: MockJsPdf };
});

vi.mock('../utils/audio', () => ({
  playTimerFinishBeep: vi.fn(),
  playShortBeep: vi.fn(),
  playCountdownWarningBeep: vi.fn(),
}));

const timedStation = (
  id: string,
  order: number,
  name: string,
  workSec: number,
  restAfterSec?: number,
  rounds?: number
) => ({
  id,
  order,
  label: name,
  ...(rounds !== undefined ? { rounds } : {}),
  completionTrigger: 'duration' as const,
  workSec,
  ...(restAfterSec !== undefined ? { restAfterSec } : {}),
  movements: [
    {
      name,
      repsOrDist: `${workSec} secondi`,
      prescriptionUnit: 'secondi' as const,
      durationSec: workSec,
    },
  ],
});

const prescriptionStation = (
  id: string,
  order: number,
  name: string,
  repsNum: number,
  restAfterSec?: number,
  rounds?: number
) => ({
  id,
  order,
  label: name,
  ...(rounds !== undefined ? { rounds } : {}),
  completionTrigger: 'prescription' as const,
  ...(restAfterSec !== undefined ? { restAfterSec } : {}),
  movements: [
    {
      name,
      repsOrDist: `${repsNum} ripetizioni`,
      prescriptionUnit: 'ripetizioni' as const,
      repsNum,
    },
  ],
});

const defaultFallbacks = {
  userProfile: DEFAULT_USER_PROFILE,
  uiTheme: 'dark' as const,
  playedVolleyballFriday: false,
  prsResetAt: null,
};

function makeMixedSequence(): MetconIntervalSequenceSpec {
  return {
    repeatMode: 'full_sequence',
    rounds: 1,
    restMode: 'after_each_station',
    stations: [
      timedStation('s1', 0, 'Assault Bike', 30, 15),
      prescriptionStation('s2', 1, 'Burpee', 12),
      timedStation('s3', 2, 'Plank Hold', 20),
    ],
  };
}

function makeTimedOnlySequence(): MetconIntervalSequenceSpec {
  return {
    repeatMode: 'full_sequence',
    rounds: 2,
    restMode: 'after_each_station',
    stations: [
      timedStation('t1', 0, 'SkiErg', 30, 10),
      timedStation('t2', 1, 'Row', 20, 10),
    ],
  };
}

function renderWithAllProviders(ui: React.ReactElement) {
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

describe('FASE M.4.3.4-R4.2 — Integration Integrity & Regression Closure', () => {
  beforeEach(() => {
    window.localStorage.clear();
    pdfMocks.textCalls = [];
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  // =========================================================================
  // F-01: MetconWorkspaceModal — INTERVAL safety & edge cases
  // =========================================================================
  describe('F-01: MetconWorkspaceModal INTERVAL safety', () => {
    it('rende INTERVAL protetto in sola lettura sui movimenti e preserva intervalState/elapsed/completionRecord su edit descrittivo', () => {
      const seq = makeMixedSequence();
      const planRes = buildIntervalExecutionPlan(seq);
      expect(planRes.ok).toBe(true);
      if (!planRes.ok) return;

      const completedState: MetconIntervalExecutionState = {
        ...createInitialIntervalExecutionState(planRes.value),
        cursorIndex: planRes.value.steps.length,
        phase: 'completed',
        phaseRemainingSec: 0,
        stationResults: planRes.value.stationSlots.map(slot => ({
          ...slot,
          status: slot.completionTrigger === 'duration' ? 'completed_by_timer' : 'confirmed_manual',
        })),
      };

      const currentMetcon: MetconResultLog = {
        title: 'Interval Misto Originale',
        type: 'interval',
        movements: seq.stations.flatMap(s => s.movements),
        roundsCompleted: 0,
        partialReps: 0,
        elapsedTimeSec: 105,
        sensations: '',
        executionStatus: 'completed',
        intervalSequence: seq,
        intervalState: completedState,
        completionRecord: {
          timerOutcome: 'protocol_finished',
          completionState: 'completed',
          evidenceKind: 'objective_complete',
          manualConfirmationApplied: false,
          stationResults: completedState.stationResults,
        },
      };

      const onApply = vi.fn();
      const onClose = vi.fn();

      renderWithAllProviders(
        <MetconWorkspaceModal
          isOpen={true}
          contextMode="executed"
          onClose={onClose}
          existingMetcon={currentMetcon}
          onUpdateActiveSessionMetcon={onApply}
        />
      );

      expect(screen.getByTestId('workspace-editor-readonly-badge')).toBeInTheDocument();
      expect(screen.getByTestId('workspace-editor-interval-summary')).toHaveTextContent('3 stazioni');
      expect(screen.getByTestId('workspace-editor-interval-readonly-notice')).toBeInTheDocument();
      expect(screen.queryByTestId('workspace-editor-add-movement')).not.toBeInTheDocument();
      expect(screen.queryByTestId('workspace-editor-protocol-select')).not.toBeInTheDocument();
      expect(screen.getByTestId('workspace-editor-interval-stations')).toHaveTextContent('Assault Bike');
      expect(screen.getByTestId('workspace-editor-interval-stations')).toHaveTextContent('Burpee');
      expect(screen.getByTestId('workspace-editor-interval-stations')).toHaveTextContent('Plank Hold');

      fireEvent.change(screen.getByTestId('workspace-editor-title'), {
        target: { value: 'Interval Misto Rinominato' },
      });

      fireEvent.click(screen.getByRole('button', { name: /Applica alla sessione/i }));
      expect(onApply).toHaveBeenCalledTimes(1);
      const applied = onApply.mock.calls[0][0] as MetconResultLog;
      expect(applied.title).toBe('Interval Misto Rinominato');
      expect(applied.type).toBe('interval');
      expect(applied.elapsedTimeSec).toBe(105);
      expect(applied.intervalSequence).toEqual(seq);
      expect(applied.intervalState).toEqual(completedState);
      expect(applied.completionRecord?.completionState).toBe('completed');
    });

    it('blocca Applica e mostra alert se intervalSequence è mancante o invalida', () => {
      const invalidSeq = {
        repeatMode: 'per_station',
        rounds: 2,
        restMode: 'between_rounds',
        stations: [timedStation('s1', 0, 'Bike', 30, 10)],
      } as unknown as MetconIntervalSequenceSpec;

      const invalidMetcon: MetconResultLog = {
        title: 'Interval Invalido',
        type: 'interval',
        movements: invalidSeq.stations.flatMap(s => s.movements),
        roundsCompleted: 0,
        partialReps: 0,
        elapsedTimeSec: 0,
        sensations: '',
        intervalSequence: invalidSeq,
      };

      const onApply = vi.fn();
      renderWithAllProviders(
        <MetconWorkspaceModal
          isOpen={true}
          contextMode="executed"
          onClose={vi.fn()}
          existingMetcon={invalidMetcon}
          onUpdateActiveSessionMetcon={onApply}
        />
      );

      expect(screen.getByTestId('workspace-editor-interval-invalid')).toBeInTheDocument();
      const applyBtn = screen.getByRole('button', { name: /Applica alla sessione/i });
      expect(applyBtn).toBeDisabled();
      fireEvent.click(applyBtn);
      expect(onApply).not.toHaveBeenCalled();

      // Missing intervalSequence completely
      cleanup();
      const missingSeqMetcon: MetconResultLog = {
        ...invalidMetcon,
        intervalSequence: undefined,
      };
      renderWithAllProviders(
        <MetconWorkspaceModal
          isOpen={true}
          contextMode="executed"
          onClose={vi.fn()}
          existingMetcon={missingSeqMetcon}
          onUpdateActiveSessionMetcon={onApply}
        />
      );
      expect(screen.getByTestId('workspace-editor-interval-invalid')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Applica alla sessione/i })).toBeDisabled();
    });

    it('sostituzione interval attivo tramite Catalogo WOD richiede conferma esplicita e azzera elapsed/state/completionRecord', () => {
      const seq = makeMixedSequence();
      const planRes = buildIntervalExecutionPlan(seq);
      expect(planRes.ok).toBe(true);
      if (!planRes.ok) return;

      const activeMetcon: MetconResultLog = {
        title: 'Interval Attivo',
        type: 'interval',
        movements: seq.stations.flatMap(s => s.movements),
        roundsCompleted: 0,
        partialReps: 0,
        elapsedTimeSec: 95,
        activeTimerStartedAt: 1_800_000_000_000,
        sensations: '',
        executionStatus: 'started',
        intervalSequence: seq,
        intervalState: {
          ...createInitialIntervalExecutionState(planRes.value),
          phaseStartedAtMs: 1_800_000_000_000,
        },
        completionRecord: {
          timerOutcome: 'interrupted',
          completionState: 'unverified',
          evidenceKind: 'insufficient_evidence',
          manualConfirmationApplied: false,
        },
      };

      const onApply = vi.fn();
      renderWithAllProviders(
        <MetconWorkspaceModal
          isOpen={true}
          contextMode="executed"
          onClose={vi.fn()}
          existingMetcon={activeMetcon}
          onUpdateActiveSessionMetcon={onApply}
        />
      );

      fireEvent.click(screen.getByRole('tab', { name: /Catalogo WOD/i }));
      fireEvent.click(screen.getByTestId('catalog-wod-card-cf_cindy'));
      fireEvent.click(screen.getByRole('button', { name: /Usa questo WOD/i }));

      const confirmDialog = screen.getByTestId('workspace-overwrite-confirm');
      fireEvent.click(within(confirmDialog).getByRole('button', { name: /Conferma sostituzione/i }));

      // Movements unlocked in Crea / Modifica
      fireEvent.click(screen.getByRole('tab', { name: /Crea \/ Modifica/i }));
      expect(screen.getByTestId('workspace-editor-add-movement')).not.toBeDisabled();

      fireEvent.click(screen.getByRole('button', { name: /Applica alla sessione/i }));
      const confirmApply = screen.getByTestId('workspace-overwrite-confirm');
      fireEvent.click(within(confirmApply).getByRole('button', { name: /Conferma sostituzione/i }));

      expect(onApply).toHaveBeenCalledTimes(1);
      const applied = onApply.mock.calls[0][0] as MetconResultLog;
      expect(applied.type).toBe('amrap');
      expect(applied.elapsedTimeSec).toBe(0);
      expect(applied.activeTimerStartedAt).toBeUndefined();
      expect(applied.intervalSequence).toBeUndefined();
      expect(applied.intervalState).toBeUndefined();
      expect(applied.completionRecord).toBeUndefined();
      expect(applied.executionStatus).toBe('planned');
    });

    it('resetta tipo, elapsed e stato quando si carica un WOD dal catalogo su un circuito INTERVAL non avviato', () => {
      const seq = makeMixedSequence();
      const currentMetcon: MetconResultLog = {
        title: 'Interval Pre-Catalogo',
        type: 'interval',
        movements: seq.stations.flatMap(s => s.movements),
        roundsCompleted: 0,
        partialReps: 0,
        elapsedTimeSec: 0,
        sensations: '',
        intervalSequence: seq,
      };
      const onApply = vi.fn();
      renderWithAllProviders(
        <MetconWorkspaceModal
          isOpen={true}
          contextMode="executed"
          onClose={vi.fn()}
          existingMetcon={currentMetcon}
          onUpdateActiveSessionMetcon={onApply}
        />
      );

      fireEvent.click(screen.getByRole('tab', { name: /Catalogo WOD/i }));
      fireEvent.click(screen.getByTestId('catalog-wod-card-cf_cindy'));
      fireEvent.click(screen.getByRole('button', { name: /Usa questo WOD/i }));
      fireEvent.click(screen.getByRole('button', { name: /Applica alla sessione/i }));

      const applied = onApply.mock.calls[0][0] as MetconResultLog;
      expect(applied.type).toBe('amrap');
      expect(applied.intervalSequence).toBeUndefined();
      expect(applied.intervalState).toBeUndefined();
      expect(applied.elapsedTimeSec).toBe(0);
    });
  });

  // =========================================================================
  // F-02: RoutineEditorModal — INTERVAL visibility, structural diff, save guard
  // =========================================================================
  describe('F-02: RoutineEditorModal INTERVAL integrity', () => {
    it('mostra INTERVAL selezionato con riepilogo stazioni, blocca movimenti, salva edit descrittivi e rimuove intervalSequence su cambio tipo', () => {
      const seq = makeTimedOnlySequence();
      const routineWithInterval: WorkoutRoutine = {
        ...DEFAULT_WEEKLY_ROUTINES[0],
        metcon: {
          id: 'mc_routine_interval',
          title: 'Interval Scheda Test',
          type: 'interval',
          durationSec: 110,
          intervalSequence: seq,
          movements: seq.stations.flatMap(s => s.movements),
          instructions: 'Segui le stazioni.',
        },
      };

      window.localStorage.setItem(
        STORAGE_KEYS.ROUTINES,
        JSON.stringify([routineWithInterval, ...DEFAULT_WEEKLY_ROUTINES.slice(1)])
      );

      const Harness: React.FC = () => {
        const { routines } = useWorkout();
        const [open, setOpen] = React.useState(true);
        return (
          <>
            <div data-testid="saved-type">{routines[0]?.metcon?.type ?? 'none'}</div>
            <div data-testid="saved-has-seq">
              {routines[0]?.metcon?.intervalSequence ? 'yes' : 'no'}
            </div>
            <div data-testid="saved-title">{routines[0]?.metcon?.title ?? ''}</div>
            <RoutineEditorModal
              routine={routines[0]}
              isOpen={open}
              onClose={() => setOpen(false)}
            />
          </>
        );
      };

      renderWithAllProviders(<Harness />);
      fireEvent.click(screen.getByRole('button', { name: /Metcon \/ WOD/i }));

      expect(screen.getByTestId('routine-interval-summary')).toHaveTextContent('2 stazioni');
      expect(screen.getByTestId('routine-interval-locked-notice')).toBeInTheDocument();

      fireEvent.click(screen.getByTestId('routine-edit-metcon-workspace'));
      const workspace = screen.getByRole('dialog', { name: /Metcon della Scheda/i });
      expect(within(workspace).getByTestId('workspace-editor-readonly-badge')).toBeInTheDocument();
      expect(within(workspace).getByTestId('workspace-editor-interval-readonly-notice')).toBeInTheDocument();
      expect(within(workspace).getByTestId('workspace-editor-interval-summary')).toHaveTextContent('2 stazioni');
      expect(within(workspace).queryByTestId('workspace-editor-add-movement')).not.toBeInTheDocument();
      expect(within(workspace).queryByTestId('workspace-editor-protocol-select')).not.toBeInTheDocument();

      // Descriptive edit preserves intervalSequence cleanly on save
      const titleInput = within(workspace).getByTestId('workspace-editor-title');
      fireEvent.change(titleInput, { target: { value: 'Interval Scheda Aggiornata' } });
      fireEvent.click(within(workspace).getByRole('button', { name: /Applica alla scheda/i }));
      fireEvent.click(screen.getByRole('button', { name: /Salva Modifiche/i }));

      expect(screen.getByTestId('saved-type')).toHaveTextContent('interval');
      expect(screen.getByTestId('saved-has-seq')).toHaveTextContent('yes');
      expect(screen.getByTestId('saved-title')).toHaveTextContent('Interval Scheda Aggiornata');
    });

    it('rimuove intervalSequence su sostituzione formato da interval -> amrap e consente esportazione backup V2 valida', () => {
      const seq = makeMixedSequence();
      const routineWithInterval: WorkoutRoutine = {
        ...DEFAULT_WEEKLY_ROUTINES[0],
        metcon: {
          id: 'mc_routine_switch',
          title: 'Da Interval ad AMRAP',
          type: 'interval',
          durationSec: 65,
          intervalSequence: seq,
          movements: seq.stations.flatMap(s => s.movements),
          instructions: 'Istruzioni',
        },
      };

      const routines = [routineWithInterval, ...DEFAULT_WEEKLY_ROUTINES.slice(1)];
      window.localStorage.setItem(STORAGE_KEYS.ROUTINES, JSON.stringify(routines));

      let capturedRoutines: WorkoutRoutine[] = [];
      const Harness: React.FC = () => {
        const { routines: currentRoutines } = useWorkout();
        capturedRoutines = currentRoutines;
        const [open, setOpen] = React.useState(true);
        return (
          <RoutineEditorModal
            routine={currentRoutines[0]}
            isOpen={open}
            onClose={() => setOpen(false)}
          />
        );
      };

      renderWithAllProviders(<Harness />);
      fireEvent.click(screen.getByRole('button', { name: /Metcon \/ WOD/i }));
      fireEvent.click(screen.getByTestId('routine-edit-metcon-workspace'));

      const workspace = screen.getByRole('dialog', { name: /Metcon della Scheda/i });
      fireEvent.click(within(workspace).getByRole('tab', { name: /Catalogo WOD/i }));
      fireEvent.click(within(workspace).getByTestId('catalog-wod-card-cf_cindy'));
      fireEvent.click(within(workspace).getByRole('button', { name: /Usa questo WOD/i }));

      // Movements are now unlocked in Crea / Modifica
      fireEvent.click(within(workspace).getByRole('tab', { name: /Crea \/ Modifica/i }));
      expect(within(workspace).getByTestId('workspace-editor-add-movement')).not.toBeDisabled();

      fireEvent.click(within(workspace).getByRole('button', { name: /Applica alla scheda/i }));
      fireEvent.click(screen.getByRole('button', { name: /Salva Modifiche/i }));

      expect(capturedRoutines[0].metcon?.type).toBe('amrap');
      expect(capturedRoutines[0].metcon?.intervalSequence).toBeUndefined();

      // Export & validate backup succeeds (F-03 + F-02 coherence)
      const exported = createBackupExport({
        routines: capturedRoutines,
        variants: INITIAL_EXERCISE_VARIANTS,
        variantWeights: {},
        sessionLogs: [],
        activeSession: null,
        userProfile: DEFAULT_USER_PROFILE,
        preferences: {
          uiTheme: 'dark',
          playedVolleyballFriday: false,
          prsResetAt: null,
          metconInventory: createMetconInventoryFromPreset('full_gym'),
        },
        progressions: { activeProgression: null },
      });
      expect(exported.ok).toBe(true);
    });

    it('impedisce il salvataggio in RoutineEditorModal se type="interval" ha intervalSequence mancante o invalida', () => {
      const invalidSeq = {
        repeatMode: 'per_station',
        rounds: 2,
        restMode: 'between_rounds',
        stations: [timedStation('s1', 0, 'Bike', 30, 10)],
      } as unknown as MetconIntervalSequenceSpec;

      const badRoutine: WorkoutRoutine = {
        ...DEFAULT_WEEKLY_ROUTINES[0],
        metcon: {
          id: 'mc_bad_int',
          title: 'Interval Corrotto',
          type: 'interval',
          durationSec: 0,
          intervalSequence: invalidSeq,
          movements: invalidSeq.stations.flatMap(s => s.movements),
          instructions: '',
        },
      };

      const onClose = vi.fn();
      renderWithAllProviders(
        <RoutineEditorModal routine={badRoutine} isOpen={true} onClose={onClose} />
      );

      fireEvent.click(screen.getByRole('button', { name: /Metcon \/ WOD/i }));
      expect(screen.getByTestId('routine-interval-invalid-alert')).toBeInTheDocument();
      const saveBtn = screen.getByRole('button', { name: /Salva Modifiche/i });
      expect(saveBtn).toBeDisabled();
      fireEvent.click(saveBtn);
      expect(onClose).not.toHaveBeenCalled();
    });

    it('verifica pure helper areIntervalSequencesEqual, hasStructuralMetconConfigChange e computeNextRoutineMetconForTypeChange', () => {
      const seqA = makeMixedSequence();
      const seqB = makeMixedSequence();
      expect(areIntervalSequencesEqual(seqA, seqB)).toBe(true);

      const seqDiffWork: MetconIntervalSequenceSpec = {
        ...seqA,
        stations: [timedStation('s1', 0, 'Assault Bike', 40, 15), ...seqA.stations.slice(1)],
      };
      expect(areIntervalSequencesEqual(seqA, seqDiffWork)).toBe(false);

      const mcA: MetconConfig = {
        id: 'm1',
        title: 'Int',
        type: 'interval',
        durationSec: 65,
        intervalSequence: seqA,
        movements: seqA.stations.flatMap(s => s.movements),
        instructions: '',
      };
      const mcB: MetconConfig = { ...mcA, intervalSequence: seqDiffWork };
      expect(hasStructuralMetconConfigChange(mcA, mcB)).toBe(true);

      const converted = computeNextRoutineMetconForTypeChange(mcA, 'rounds_cap');
      expect(converted.type).toBe('rounds_cap');
      expect(converted.intervalSequence).toBeUndefined();
    });
  });

  // =========================================================================
  // F-03: backupService strict plan & completionRecord cross-validation
  // =========================================================================
  describe('F-03: backupService semantic cross-validation', () => {
    type DeepMutable<T> = T extends readonly (infer U)[]
      ? DeepMutable<U>[]
      : T extends object
      ? { -readonly [K in keyof T]: DeepMutable<T[K]> }
      : T;

    const buildV2BackupJson = (mutate: (data: DeepMutable<ReturnType<typeof baseData>>) => void): string => {
      const d = baseData() as unknown as DeepMutable<ReturnType<typeof baseData>>;
      mutate(d);
      return JSON.stringify({
        format: BACKUP_FORMAT,
        schemaVersion: BACKUP_SCHEMA_VERSION,
        appVersion: '0.0.0',
        exportedAt: '2026-12-26T10:00:00.000Z',
        data: d,
      });
    };

    const baseData = () => {
      const seq = makeMixedSequence();
      const planRes = buildIntervalExecutionPlan(seq);
      if (!planRes.ok) throw new Error('Invalid test sequence');
      const initial = createInitialIntervalExecutionState(planRes.value);
      const completedState: MetconIntervalExecutionState = {
        ...initial,
        cursorIndex: planRes.value.steps.length,
        phase: 'completed',
        phaseRemainingSec: 0,
        stationResults: planRes.value.stationSlots.map(slot => ({
          ...slot,
          status:
            slot.completionTrigger === 'duration' ? 'completed_by_timer' : 'confirmed_manual',
        })),
      };

      const log: WorkoutSessionLog = {
        id: 'sess_int_base',
        routineId: DEFAULT_WEEKLY_ROUTINES[0].id,
        routineTitle: 'Sessione Interval',
        dayKey: 'lun',
        date: '2026-12-26T10:00:00.000Z',
        startTime: 1_800_000_000_000,
        endTime: 1_800_000_120_000,
        durationSec: 120,
        completed: true,
        exerciseLogs: [],
        totalActualRestSec: 0,
        averageRestSec: 0,
        restPeriods: [],
        metconLog: {
          title: 'Mixed Interval',
          type: 'interval',
          movements: seq.stations.flatMap(s => s.movements),
          roundsCompleted: 0,
          partialReps: 0,
          elapsedTimeSec: 65,
          sensations: '',
          executionStatus: 'completed',
          intervalSequence: seq,
          intervalState: completedState,
          completionRecord: {
            timerOutcome: 'protocol_finished',
            completionState: 'completed',
            evidenceKind: 'objective_complete',
            manualConfirmationApplied: false,
            stationResults: completedState.stationResults.map(s => ({ ...s })),
          },
        },
      };

      return {
        routines: DEFAULT_WEEKLY_ROUTINES,
        variants: INITIAL_EXERCISE_VARIANTS,
        variantWeights: {},
        sessionLogs: [log],
        activeSession: null as WorkoutSessionLog | null,
        userProfile: DEFAULT_USER_PROFILE,
        preferences: {
          uiTheme: 'dark' as const,
          playedVolleyballFriday: false,
          prsResetAt: null,
          metconInventory: createMetconInventoryFromPreset('full_gym'),
        },
        progressions: { activeProgression: null },
      };
    };

    it('rifiuta intervalState con cursorIndex fuori piano, phase incoerente o awaiting_prescription con phaseStartedAtMs', () => {
      const outOfBounds = buildV2BackupJson(d => {
        d.sessionLogs[0].metconLog!.intervalState!.cursorIndex = 99;
      });
      expect(validateAndParseBackup(outOfBounds, defaultFallbacks).ok).toBe(false);

      const wrongPhaseAtStep0 = buildV2BackupJson(d => {
        const st = d.sessionLogs[0].metconLog!.intervalState!;
        st.cursorIndex = 0; // step 0 is 'work'
        st.phase = 'rest';
        st.stationResults = st.stationResults.map(s => ({ ...s, status: 'pending' }));
        d.sessionLogs[0].metconLog!.completionRecord = undefined;
      });
      expect(validateAndParseBackup(wrongPhaseAtStep0, defaultFallbacks).ok).toBe(false);

      const completedTooEarly = buildV2BackupJson(d => {
        const st = d.sessionLogs[0].metconLog!.intervalState!;
        st.cursorIndex = 1;
        st.phase = 'completed';
      });
      expect(validateAndParseBackup(completedTooEarly, defaultFallbacks).ok).toBe(false);

      const awaitingWithActiveTimer = buildV2BackupJson(d => {
        const seq = d.sessionLogs[0].metconLog!.intervalSequence!;
        const plan = buildIntervalExecutionPlan(seq);
        if (!plan.ok) throw new Error('plan');
        const st = d.sessionLogs[0].metconLog!.intervalState!;
        // stepIndex 2 in makeMixedSequence is awaiting_prescription ('s2')
        st.cursorIndex = 2;
        st.currentStationId = 's2';
        st.currentStationOrder = 1;
        st.currentStationRepetition = 1;
        st.phase = 'awaiting_prescription';
        st.phaseRemainingSec = null;
        st.phaseDurationSec = null;
        st.phaseStartedAtMs = 1_800_000_050_000;
        st.stationResults = plan.value.stationSlots.map((slot, idx) => ({
          ...slot,
          status: idx === 0 ? 'completed_by_timer' : 'pending',
        }));
        d.sessionLogs[0].metconLog!.completionRecord = undefined;
      });
      expect(validateAndParseBackup(awaitingWithActiveTimer, defaultFallbacks).ok).toBe(false);
    });

    it('rifiuta trigger-status mismatch e slot/cursor mismatch in intervalState', () => {
      const rxCompletedByTimer = buildV2BackupJson(d => {
        const st = d.sessionLogs[0].metconLog!.intervalState!;
        // stationSlots[1] is 'prescription'
        st.stationResults[1].status = 'completed_by_timer';
      });
      expect(validateAndParseBackup(rxCompletedByTimer, defaultFallbacks).ok).toBe(false);

      const durationConfirmedManual = buildV2BackupJson(d => {
        const st = d.sessionLogs[0].metconLog!.intervalState!;
        // stationSlots[0] is 'duration'
        st.stationResults[0].status = 'confirmed_manual';
      });
      expect(validateAndParseBackup(durationConfirmedManual, defaultFallbacks).ok).toBe(false);

      const wrongStationId = buildV2BackupJson(d => {
        d.sessionLogs[0].metconLog!.intervalState!.stationResults[0].stationId = 'tampered_id';
      });
      expect(validateAndParseBackup(wrongStationId, defaultFallbacks).ok).toBe(false);

      const pendingBeforeCursor = buildV2BackupJson(d => {
        d.sessionLogs[0].metconLog!.intervalState!.stationResults[0].status = 'pending';
      });
      expect(validateAndParseBackup(pendingBeforeCursor, defaultFallbacks).ok).toBe(false);
    });

    it('rifiuta completionRecord incoerente (completed/user_confirmed con skipped o pending, rounds_cap parziale forzato completed, mismatch activeSession)', () => {
      const skippedClaimedComplete = buildV2BackupJson(d => {
        const st = d.sessionLogs[0].metconLog!.intervalState!;
        st.stationResults[1].status = 'skipped';
        d.sessionLogs[0].metconLog!.completionRecord = {
          timerOutcome: 'interrupted',
          completionState: 'completed',
          evidenceKind: 'user_confirmed',
          manualConfirmationApplied: true,
          stationResults: st.stationResults,
        };
      });
      expect(validateAndParseBackup(skippedClaimedComplete, defaultFallbacks).ok).toBe(false);

      const divergentStationResults = buildV2BackupJson(d => {
        const st = d.sessionLogs[0].metconLog!.intervalState!;
        st.stationResults[1].status = 'skipped';
        // completionRecord falsely claims confirmed_manual
        d.sessionLogs[0].metconLog!.completionRecord!.stationResults![1].status =
          'confirmed_manual';
      });
      expect(validateAndParseBackup(divergentStationResults, defaultFallbacks).ok).toBe(false);

      const finishedProtocolBeforeStateCompleted = buildV2BackupJson(d => {
        const seq = d.sessionLogs[0].metconLog!.intervalSequence!;
        const plan = buildIntervalExecutionPlan(seq);
        if (!plan.ok) throw new Error('plan');
        const st = d.sessionLogs[0].metconLog!.intervalState!;
        st.cursorIndex = 2;
        st.currentStationId = 's2';
        st.currentStationOrder = 1;
        st.currentStationRepetition = 1;
        st.phase = 'awaiting_prescription';
        st.phaseRemainingSec = null;
        st.phaseDurationSec = null;
        st.stationResults = plan.value.stationSlots.map((slot, idx) => ({
          ...slot,
          status: idx === 0 ? 'completed_by_timer' : 'pending',
        }));
        d.sessionLogs[0].metconLog!.completionRecord = {
          timerOutcome: 'protocol_finished',
          completionState: 'partial',
          evidenceKind: 'objective_incomplete',
          manualConfirmationApplied: false,
          stationResults: st.stationResults,
        };
      });
      expect(validateAndParseBackup(finishedProtocolBeforeStateCompleted, defaultFallbacks).ok).toBe(
        false
      );

      const roundsCapTamperedComplete = buildV2BackupJson(d => {
        d.sessionLogs[0].metconLog = {
          title: 'Rounds Cap Tampered',
          type: 'rounds_cap',
          movements: [{ name: 'Burpee', repsOrDist: '10 reps' }],
          targetRounds: 5,
          roundsCompleted: 2,
          partialReps: 0,
          timeCapSec: 600,
          elapsedTimeSec: 600,
          sensations: '',
          executionStatus: 'completed',
          completionRecord: {
            timerOutcome: 'time_cap_reached',
            completionState: 'completed',
            evidenceKind: 'user_confirmed',
            manualConfirmationApplied: true,
          },
        };
      });
      expect(validateAndParseBackup(roundsCapTamperedComplete, defaultFallbacks).ok).toBe(false);

      const nonIntervalWithStationResults = buildV2BackupJson(d => {
        const stResults = d.sessionLogs[0].metconLog!.intervalState!.stationResults;
        d.sessionLogs[0].metconLog = {
          title: 'AMRAP Spurious Stations',
          type: 'amrap',
          movements: [{ name: 'Burpee', repsOrDist: '10 reps' }],
          roundsCompleted: 3,
          partialReps: 0,
          timeCapSec: 300,
          elapsedTimeSec: 300,
          sensations: '',
          completionRecord: {
            timerOutcome: 'protocol_finished',
            completionState: 'completed',
            evidenceKind: 'objective_complete',
            manualConfirmationApplied: false,
            stationResults: stResults,
          },
        };
      });
      expect(validateAndParseBackup(nonIntervalWithStationResults, defaultFallbacks).ok).toBe(
        false
      );

      // Corrupt activeSession must ALSO be rejected
      const corruptActiveSession = buildV2BackupJson(d => {
        const validLog = structuredClone(d.sessionLogs[0]);
        validLog.id = 'active_corrupt';
        validLog.completed = false;
        validLog.metconLog!.intervalState!.phase = 'rest'; // cursorIndex is at end
        d.activeSession = validLog;
      });
      expect(validateAndParseBackup(corruptActiveSession, defaultFallbacks).ok).toBe(false);
    });

    it('accetta e preserva backup V2 validi parziali (interrupted/skipped) e migrazione legacy V1 intatti', () => {
      const partialValidJson = buildV2BackupJson(d => {
        const st = d.sessionLogs[0].metconLog!.intervalState!;
        st.stationResults[1].status = 'skipped';
        d.sessionLogs[0].metconLog!.completionRecord = {
          timerOutcome: 'interrupted',
          completionState: 'partial',
          evidenceKind: 'objective_incomplete',
          manualConfirmationApplied: false,
          stationResults: st.stationResults,
        };
      });
      const resV2 = validateAndParseBackup(partialValidJson, defaultFallbacks);
      expect(resV2.ok).toBe(true);
      if (resV2.ok) {
        expect(resV2.payload.backup.data.sessionLogs[0].metconLog?.completionRecord?.completionState).toBe('partial');
      }

      // V1 legacy AMRAP without interval fields or completionRecord
      const v1Legacy = JSON.stringify({
        format: BACKUP_FORMAT,
        schemaVersion: LEGACY_V1_BACKUP_SCHEMA_VERSION,
        appVersion: '0.0.0',
        exportedAt: '2026-11-01T10:00:00.000Z',
        data: {
          ...baseData(),
          sessionLogs: [
            {
              id: 'sess_v1_clean',
              routineId: DEFAULT_WEEKLY_ROUTINES[0].id,
              routineTitle: 'Storico Legacy V1',
              date: '2026-11-01T10:00:00.000Z',
              startTime: 1_793_527_200_000,
              durationSec: 480,
              completed: true,
              exerciseLogs: [],
              totalActualRestSec: 0,
              averageRestSec: 0,
              restPeriods: [],
              metconLog: {
                title: 'AMRAP V1',
                type: 'amrap',
                movements: [{ name: 'Push-up', repsOrDist: '10 reps' }],
                roundsCompleted: 6,
                partialReps: 2,
                timeCapSec: 480,
                elapsedTimeSec: 480,
                sensations: 'Ottimo',
              },
            },
          ],
        },
      });
      const resV1 = validateAndParseBackup(v1Legacy, defaultFallbacks);
      expect(resV1.ok).toBe(true);
      if (resV1.ok) {
        expect(resV1.payload.summary.sourceKind).toBe('v1_migrated');
        expect(resV1.payload.backup.data.sessionLogs[0].metconLog?.intervalSequence).toBeUndefined();
      }
    });
  });

  // =========================================================================
  // F-04: INTERVAL elapsed capping on awaiting_prescription, completed, and live lifecycle
  // =========================================================================
  describe('F-04: INTERVAL elapsedTimeSec capping e sincronizzazione live', () => {
    it('advanceIntervalStateByTimeWithElapsed e resolveMetconElapsedSec fermano il conteggio su awaiting_prescription anche dopo 10 minuti di idle', () => {
      const seq = makeMixedSequence(); // 30s work -> 15s rest -> awaiting_prescription -> 20s work
      const planRes = buildIntervalExecutionPlan(seq);
      expect(planRes.ok).toBe(true);
      if (!planRes.ok) return;

      const t0 = 1_800_000_000_000;
      const initial = {
        ...createInitialIntervalExecutionState(planRes.value),
        phaseStartedAtMs: t0,
      };

      // After 10 minutes idle, only 30s work + 15s rest = 45s were actually executed
      const adv = advanceIntervalStateByTimeWithElapsed(planRes.value, initial, t0 + 600_000);
      expect(adv.nextState.phase).toBe('awaiting_prescription');
      expect(adv.activeElapsedConsumedSec).toBe(45);

      const metcon: MetconResultLog = {
        title: 'Mixed Elapsed Test',
        type: 'interval',
        movements: seq.stations.flatMap(s => s.movements),
        roundsCompleted: 0,
        partialReps: 0,
        elapsedTimeSec: 0,
        activeTimerStartedAt: t0,
        sensations: '',
        intervalSequence: seq,
        intervalState: initial,
      };

      expect(resolveMetconElapsedSec(metcon, t0 + 600_000)).toBe(45);

      // If intermediate tick already transitioned phaseStartedAtMs to rest (t0 + 30s):
      const tickedRest = advanceIntervalStateByTimeWithElapsed(planRes.value, initial, t0 + 30_000).nextState;
      const metconAfterTick: MetconResultLog = {
        ...metcon,
        intervalState: tickedRest,
      };
      expect(resolveMetconElapsedSec(metconAfterTick, t0 + 600_000)).toBe(45);

      // Already awaiting_prescription -> never accumulates even if activeTimerStartedAt was stale
      const metconAwaiting: MetconResultLog = {
        ...metcon,
        elapsedTimeSec: 45,
        intervalState: adv.nextState,
      };
      expect(resolveMetconElapsedSec(metconAwaiting, t0 + 999_000)).toBe(45);
    });

    it('dopo conferma prescrizione sull ultima stazione timed (20s), idle di 5 minuti produce esattamente +20s (=65s) e zero drift dopo completamento', () => {
      const seq = makeMixedSequence();
      const planRes = buildIntervalExecutionPlan(seq);
      expect(planRes.ok).toBe(true);
      if (!planRes.ok) return;

      const tConfirm = 1_800_000_500_000;
      // Cursor 3 = 's3' work 20s
      const atLastStation: MetconIntervalExecutionState = {
        currentRound: 1,
        currentStationId: 's3',
        currentStationOrder: 2,
        currentStationRepetition: 1,
        cursorIndex: 3,
        phase: 'work',
        phaseRemainingSec: 20,
        phaseDurationSec: 20,
        phaseStartedAtMs: tConfirm,
        stationResults: planRes.value.stationSlots.map((slot, i) => ({
          ...slot,
          status:
            i === 0 ? 'completed_by_timer' : i === 1 ? 'confirmed_manual' : 'pending',
        })),
        totalRestSecExecuted: 15,
      };

      const metconLast: MetconResultLog = {
        title: 'Mixed Last Leg',
        type: 'interval',
        movements: seq.stations.flatMap(s => s.movements),
        roundsCompleted: 0,
        partialReps: 0,
        elapsedTimeSec: 45,
        activeTimerStartedAt: tConfirm,
        sensations: '',
        intervalSequence: seq,
        intervalState: atLastStation,
      };

      expect(resolveMetconElapsedSec(metconLast, tConfirm + 300_000)).toBe(65);
    });

    it('gestisce pausa/ripresa su timed-only e salva elapsedTimeSec corretto in finishWorkout dopo gap prolungato', () => {
      vi.useFakeTimers();
      const t0 = 1_800_000_000_000;
      vi.setSystemTime(t0);

      const seq = makeTimedOnlySequence(); // 2 rounds * (30s + 10s + 20s + 10s) - last rest depends on after_each_station (70s) => 110s? Let's check plan.
      const planRes = buildIntervalExecutionPlan(seq);
      expect(planRes.ok).toBe(true);
      if (!planRes.ok) return;
      const expectedTotal = planRes.value.durationSummary.prescribedDurationSec!;

      const activeSession: WorkoutSessionLog = {
        id: 'sess_live_interval_f04',
        routineId: DEFAULT_WEEKLY_ROUTINES[0].id,
        routineTitle: 'Live Interval Cap',
        date: new Date(t0).toISOString(),
        startTime: t0,
        durationSec: 0,
        completed: false,
        exerciseLogs: [],
        totalActualRestSec: 0,
        averageRestSec: 0,
        restPeriods: [],
        metconLog: {
          title: 'Timed Only Interval',
          type: 'interval',
          movements: seq.stations.flatMap(s => s.movements),
          roundsCompleted: 0,
          partialReps: 0,
          elapsedTimeSec: 0,
          sensations: '',
          executionStatus: 'planned',
          intervalSequence: seq,
          intervalState: createInitialIntervalExecutionState(planRes.value),
        },
      };
      window.localStorage.setItem(STORAGE_KEYS.ACTIVE_SESSION, JSON.stringify(activeSession));

      let ctxRef!: ReturnType<typeof useWorkout>;
      const Harness: React.FC = () => {
        const ctx = useWorkout();
        ctxRef = ctx;
        if (!ctx.activeSession?.metconLog) return null;
        return (
          <MetconSection
            metconLog={ctx.activeSession.metconLog}
            onOpenCustomizer={vi.fn()}
            onUpdate={updater =>
              ctx.updateActiveSession(prev =>
                prev?.metconLog ? { ...prev, metconLog: updater(prev.metconLog) } : prev
              )
            }
          />
        );
      };

      renderWithAllProviders(<Harness />);

      // Start
      fireEvent.click(screen.getByRole('button', { name: /^Avvia$/i }));
      // Advance 12s -> Pause
      act(() => {
        vi.advanceTimersByTime(12_000);
      });
      fireEvent.click(screen.getByRole('button', { name: /Pausa/i }));
      expect(ctxRef.activeSession?.metconLog?.elapsedTimeSec).toBe(12);

      // Stay paused 5 minutes (300s) -> must still be 12s
      act(() => {
        vi.advanceTimersByTime(300_000);
      });
      expect(ctxRef.activeSession?.metconLog?.elapsedTimeSec).toBe(12);

      // Resume -> advance 10 minutes past total prescribed duration -> finishWorkout
      fireEvent.click(screen.getByRole('button', { name: /Riprendi/i }));
      act(() => {
        vi.advanceTimersByTime(600_000);
      });

      act(() => {
        ctxRef.finishWorkout();
      });

      const saved = ctxRef.sessionLogs[0].metconLog!;
      expect(saved.elapsedTimeSec).toBe(expectedTotal);
      expect(saved.completionRecord?.completionState).toBe('completed');
    });
  });

  // =========================================================================
  // F-05: WorkoutHistoryView & pdfExport interval vs round reporting
  // =========================================================================
  describe('F-05: WorkoutHistoryView & pdfExport summary metrics', () => {
    const makeIntervalSession = (
      id: string,
      doneCount: number,
      skipCount: number,
      totalCount: number,
      elapsedTimeSec = 105
    ): WorkoutSessionLog => {
      const seq = makeMixedSequence();
      const planRes = buildIntervalExecutionPlan(seq);
      if (!planRes.ok) throw new Error('plan');
      const stationResults = planRes.value.stationSlots.slice(0, totalCount).map((slot, idx) => ({
        ...slot,
        status:
          idx < doneCount
            ? slot.completionTrigger === 'duration'
              ? ('completed_by_timer' as const)
              : ('confirmed_manual' as const)
            : idx < doneCount + skipCount
              ? ('skipped' as const)
              : ('pending' as const),
      }));
      return {
        id,
        routineId: 'r_int',
        routineTitle: `Interval Session ${id}`,
        date: '2026-11-27T10:00:00.000Z',
        startTime: Date.parse('2026-11-27T10:00:00.000Z'),
        durationSec: elapsedTimeSec,
        completed: true,
        exerciseLogs: [],
        totalActualRestSec: 0,
        averageRestSec: 0,
        restPeriods: [],
        metconLog: {
          title: 'Mixed Interval Test',
          type: 'interval',
          movements: seq.stations.flatMap(s => s.movements),
          roundsCompleted: 0,
          partialReps: 0,
          elapsedTimeSec,
          sensations: 'Buon controllo',
          executionStatus: doneCount === totalCount ? 'completed' : 'started',
          intervalSequence: seq,
          intervalState: {
            ...createInitialIntervalExecutionState(planRes.value),
            cursorIndex: planRes.value.steps.length,
            phase: 'completed',
            phaseRemainingSec: 0,
            stationResults,
          },
          completionRecord: resolveMetconCompletionRecord({
            title: 'Mixed Interval Test',
            type: 'interval',
            movements: [],
            roundsCompleted: 0,
            partialReps: 0,
            elapsedTimeSec,
            sensations: '',
            intervalState: {
              ...createInitialIntervalExecutionState(planRes.value),
              cursorIndex: planRes.value.steps.length,
              phase: 'completed',
              phaseRemainingSec: 0,
              stationResults,
            },
          }),
        },
      };
    };

    const makeAmrapSession = (id: string, roundsCompleted: number): WorkoutSessionLog => ({
      id,
      routineId: 'r_amrap',
      routineTitle: 'AMRAP Classico',
      date: '2026-11-26T10:00:00.000Z',
      startTime: Date.parse('2026-11-26T10:00:00.000Z'),
      durationSec: 480,
      completed: true,
      exerciseLogs: [],
      totalActualRestSec: 0,
      averageRestSec: 0,
      restPeriods: [],
      metconLog: {
        title: 'AMRAP 8m',
        type: 'amrap',
        movements: [{ name: 'Burpee', repsOrDist: '10 reps' }],
        roundsCompleted,
        partialReps: 3,
        timeCapSec: 480,
        elapsedTimeSec: 480,
        sensations: '',
        executionStatus: 'completed',
      },
    });

    it('mostra Stazioni (e saltate) invece di Giri chiusi sulla card pura INTERVAL e aggiorna Statistiche per solo-interval, misto e solo-round', () => {
      vi.useFakeTimers();
      vi.setSystemTime(Date.parse('2026-11-28T12:00:00.000Z'));

      // 1) Interval-only history
      const intPartial = makeIntervalSession('s_int_1', 2, 1, 3, 90);
      window.localStorage.setItem(STORAGE_KEYS.SESSION_LOGS, JSON.stringify([intPartial]));
      renderWithAllProviders(<WorkoutHistoryView />);

      // Collapsed card must show "Stazioni" and "2/3" with skipped label, NOT "Giri chiusi"
      expect(screen.getByText('Stazioni')).toBeInTheDocument();
      expect(screen.getByText('2/3')).toBeInTheDocument();
      expect(screen.getByText(/1 salt\./i)).toBeInTheDocument();
      expect(screen.queryByText('Giri chiusi')).not.toBeInTheDocument();

      // Switch to Statistiche tab
      fireEvent.click(screen.getByRole('button', { name: /Statistiche/i }));
      expect(screen.getByText('Metcon & Circuiti')).toBeInTheDocument();
      expect(screen.getByText('2/3 stazioni')).toBeInTheDocument();
      expect(screen.getByText('Stazioni INTERVAL completate')).toBeInTheDocument();
      expect(screen.queryByText('0 round')).not.toBeInTheDocument();

      // 2) Mixed AMRAP + INTERVAL
      cleanup();
      window.localStorage.setItem(
        STORAGE_KEYS.SESSION_LOGS,
        JSON.stringify([intPartial, makeAmrapSession('s_amrap_1', 5)])
      );
      renderWithAllProviders(<WorkoutHistoryView />);
      fireEvent.click(screen.getByRole('button', { name: /Statistiche/i }));
      expect(screen.getByText('5 round · 2/3 staz.')).toBeInTheDocument();
      expect(screen.getByText('Giri e stazioni completati')).toBeInTheDocument();

      // 3) Round-based only -> unchanged wording
      cleanup();
      window.localStorage.setItem(
        STORAGE_KEYS.SESSION_LOGS,
        JSON.stringify([makeAmrapSession('s_amrap_only', 6)])
      );
      renderWithAllProviders(<WorkoutHistoryView />);
      fireEvent.click(screen.getByRole('button', { name: /Statistiche/i }));
      expect(screen.getByText('6 round')).toBeInTheDocument();
      expect(screen.getByText('Giri completati')).toBeInTheDocument();
    });

    it('calcola correttamente totalMetconInterval* in buildWorkoutPdfReportData e rende KPI PDF coerenti per solo-interval, misto e solo-AMRAP', async () => {
      const intComplete = makeIntervalSession('pdf_int_1', 3, 0, 3, 0); // <1s completion case too!
      expect(isExecutedMetconLog(intComplete.metconLog)).toBe(true);

      const intOnlyReport = buildWorkoutPdfReportData({
        sessionLogs: [intComplete],
        variants: INITIAL_EXERCISE_VARIANTS,
        variantWeights: {},
        timeFilterLabel: 'Tutto',
        exerciseTypeFilterLabel: 'Tutti',
        userProfile: DEFAULT_USER_PROFILE,
      });
      expect(intOnlyReport.totalMetconSessions).toBe(1);
      expect(intOnlyReport.totalMetconRounds).toBe(0);
      expect(intOnlyReport.totalMetconIntervalSessions).toBe(1);
      expect(intOnlyReport.totalMetconIntervalStationsCompleted).toBe(3);
      expect(intOnlyReport.totalMetconIntervalStationsTotal).toBe(3);

      await generateWorkoutStatisticsPdf({
        sessionLogs: [intComplete],
        variants: INITIAL_EXERCISE_VARIANTS,
        variantWeights: {},
        timeFilterLabel: 'Tutto',
        exerciseTypeFilterLabel: 'Tutti',
        userProfile: DEFAULT_USER_PROFILE,
      });
      expect(pdfMocks.textCalls).toContain('CIRCUITI METCON (INTERVAL)');
      expect(pdfMocks.textCalls).toContain('3/3 stazioni');

      // Mixed AMRAP + INTERVAL
      pdfMocks.textCalls = [];
      const amrap = makeAmrapSession('pdf_amrap_1', 4);
      const mixedReport = buildWorkoutPdfReportData({
        sessionLogs: [intComplete, amrap],
        variants: INITIAL_EXERCISE_VARIANTS,
        variantWeights: {},
        timeFilterLabel: 'Tutto',
        exerciseTypeFilterLabel: 'Tutti',
        userProfile: DEFAULT_USER_PROFILE,
      });
      expect(mixedReport.totalMetconSessions).toBe(2);
      expect(mixedReport.totalMetconRounds).toBe(4);
      expect(mixedReport.totalMetconIntervalSessions).toBe(1);
      expect(mixedReport.totalMetconIntervalStationsCompleted).toBe(3);
      expect(mixedReport.totalMetconIntervalStationsTotal).toBe(3);

      await generateWorkoutStatisticsPdf({
        sessionLogs: [intComplete, amrap],
        variants: INITIAL_EXERCISE_VARIANTS,
        variantWeights: {},
        timeFilterLabel: 'Tutto',
        exerciseTypeFilterLabel: 'Tutti',
        userProfile: DEFAULT_USER_PROFILE,
      });
      expect(pdfMocks.textCalls).toContain('CIRCUITI METCON & INTERVAL');
      expect(pdfMocks.textCalls).toContain('4 round • 3/3 staz.');

      // AMRAP-only preserves legacy KPI title
      pdfMocks.textCalls = [];
      await generateWorkoutStatisticsPdf({
        sessionLogs: [amrap],
        variants: INITIAL_EXERCISE_VARIANTS,
        variantWeights: {},
        timeFilterLabel: 'Tutto',
        exerciseTypeFilterLabel: 'Tutti',
        userProfile: DEFAULT_USER_PROFILE,
      });
      expect(pdfMocks.textCalls).toContain('CIRCUITI METCON (AMRAP/EMOM)');
      expect(pdfMocks.textCalls).toContain('4 round');
    });
  });
});
