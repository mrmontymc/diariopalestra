// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ThemeProvider } from '../context/ThemeContext';
import { ToastProvider } from '../context/ToastContext';
import { TabUiStateProvider } from '../context/TabUiStateContext';
import { WorkoutProvider, useWorkout } from '../context/WorkoutContext';
import { HeartRateProvider } from '../context/HeartRateContext';
import { MetconWorkspaceModal } from '../components/MetconWorkspaceModal';
import { MetconSection } from '../components/MetconSection';
import { ActiveWorkoutView } from '../components/ActiveWorkoutView';
import { CROSSFIT_BENCHMARK_WODS } from '../data/crossfitBenchmarkWods';
import { toNavySealMetconResultLog } from '../data/navySealWorkouts';
import { DEFAULT_WEEKLY_ROUTINES } from '../data/defaultProgram';
import { INITIAL_EXERCISE_VARIANTS } from '../data/defaultVariants';
import * as metconGenerator from '../utils/metconGenerator';
import { computeStopwatchUpSnapshot } from '../utils/metconTiming';
import {
  DEFAULT_USER_PROFILE,
  deriveMetconTimerOutcome,
  resolveMetconCompletionRecord
} from '../utils/calorieCalculator';
import {
  BACKUP_SCHEMA_VERSION,
  createBackupExport,
  validateAndParseBackup
} from '../utils/backupService';
import { createMetconInventoryFromPreset } from '../utils/metconInventory';
import { writePersistedMetconInventory } from '../utils/metconInventoryStorage';
import { STORAGE_KEYS } from '../utils/storagePersistence';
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

const makeMovements = (count = 3) =>
  [
    { variantId: 'pull_up', name: 'Pull-up', repsOrDist: '5 rip' },
    { variantId: 'push_up', name: 'Push-up', repsOrDist: '10 rip' },
    { variantId: 'air_squat', name: 'Air Squat', repsOrDist: '15 rip' },
    { variantId: 'burpee', name: 'Burpee', repsOrDist: '10 rip' }
  ].slice(0, count);

const makeMetconLog = (overrides: Partial<MetconResultLog> = {}): MetconResultLog => ({
  title: 'Test Metcon R3',
  type: 'for_time',
  movements: makeMovements(3),
  roundsCompleted: 0,
  partialReps: 0,
  elapsedTimeSec: 0,
  sensations: '',
  ...overrides
});

describe('FASE M.4.3.4-R3 — R2 Closure Gate & Separazione operativa timerOutcome / completionState', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.useRealTimers();
    localStorage.clear();
  });

  // =========================================================================
  // PARTE A — R2 CLOSURE GATE A: targetRounds / roundsCapRefRounds lifecycle
  // =========================================================================
  describe('R2 Closure Gate A — MetconWorkspaceModal targetRounds & roundsCapRefRounds', () => {
    it('1. Chelsea (emom 30) -> For Time preserva targetRounds e rimuove metadati EMOM', () => {
      const chelsea = CROSSFIT_BENCHMARK_WODS.find(w => w.id === 'cf_chelsea')!;
      const initial = toNavySealMetconResultLog(chelsea);
      const onSave = vi.fn();

      renderWithProviders(
        <MetconWorkspaceModal
          isOpen
          contextMode="executed"
          onClose={() => {}}
          existingMetcon={initial}
          onUpdateActiveSessionMetcon={onSave}
        />
      );

      fireEvent.change(screen.getByTestId('workspace-editor-protocol-select'), {
        target: { value: 'for_time' }
      });
      fireEvent.click(screen.getByRole('button', { name: /Applica alla sessione/i }));

      expect(onSave).toHaveBeenCalledTimes(1);
      const saved: MetconResultLog = onSave.mock.calls[0][0];
      expect(saved.type).toBe('for_time');
      expect(saved.targetRounds).toBe(30);
      expect(saved.emomIntervalSec).toBeUndefined();
      expect(saved.emomMode).toBeUndefined();
    });

    it('2. Chelsea (emom 30) -> AMRAP salva targetRounds undefined e rimuove metadati EMOM', () => {
      const chelsea = CROSSFIT_BENCHMARK_WODS.find(w => w.id === 'cf_chelsea')!;
      const initial = toNavySealMetconResultLog(chelsea);
      const onSave = vi.fn();

      renderWithProviders(
        <MetconWorkspaceModal
          isOpen
          contextMode="executed"
          onClose={() => {}}
          existingMetcon={initial}
          onUpdateActiveSessionMetcon={onSave}
        />
      );

      fireEvent.change(screen.getByTestId('workspace-editor-protocol-select'), {
        target: { value: 'amrap' }
      });
      fireEvent.click(screen.getByRole('button', { name: /Applica alla sessione/i }));

      const saved: MetconResultLog = onSave.mock.calls[0][0];
      expect(saved.type).toBe('amrap');
      expect(saved.targetRounds).toBeUndefined();
      expect(saved.emomIntervalSec).toBeUndefined();
      expect(saved.emomMode).toBeUndefined();
    });

    it('3. Chelsea (emom 30) -> Rounds Cap azzera roundsCapRefRounds e salva targetRounds undefined', () => {
      const chelsea = CROSSFIT_BENCHMARK_WODS.find(w => w.id === 'cf_chelsea')!;
      const initial = toNavySealMetconResultLog(chelsea);
      const onSave = vi.fn();

      renderWithProviders(
        <MetconWorkspaceModal
          isOpen
          contextMode="executed"
          onClose={() => {}}
          existingMetcon={initial}
          onUpdateActiveSessionMetcon={onSave}
        />
      );

      fireEvent.change(screen.getByTestId('workspace-editor-protocol-select'), {
        target: { value: 'rounds_cap' }
      });
      fireEvent.click(screen.getByRole('button', { name: /Applica alla sessione/i }));

      const saved: MetconResultLog = onSave.mock.calls[0][0];
      expect(saved.type).toBe('rounds_cap');
      expect(saved.targetRounds).toBeUndefined();
      expect(saved.emomIntervalSec).toBeUndefined();
      expect(saved.emomMode).toBeUndefined();
    });

    it('4. Preset Rounds Cap salva targetRounds=3 e timeCapSec=600', () => {
      const onSave = vi.fn();
      const initial = makeMetconLog({
        type: 'rounds_cap',
        targetRounds: 3,
        timeCapSec: 600
      });

      renderWithProviders(
        <MetconWorkspaceModal
          isOpen
          contextMode="executed"
          onClose={() => {}}
          existingMetcon={initial}
          onUpdateActiveSessionMetcon={onSave}
        />
      );

      fireEvent.click(screen.getByRole('button', { name: /Applica alla sessione/i }));

      const saved: MetconResultLog = onSave.mock.calls[0][0];
      expect(saved.type).toBe('rounds_cap');
      expect(saved.targetRounds).toBe(3);
      expect(saved.timeCapSec).toBe(600);
    });

    it('5. Apertura e salvataggio diretto di Rounds Cap esistente preserva targetRounds e timeCapSec', () => {
      const existing = makeMetconLog({
        type: 'rounds_cap',
        targetRounds: 4,
        timeCapSec: 720
      });
      const onSave = vi.fn();

      renderWithProviders(
        <MetconWorkspaceModal
          isOpen
          contextMode="executed"
          onClose={() => {}}
          existingMetcon={existing}
          onUpdateActiveSessionMetcon={onSave}
        />
      );

      fireEvent.click(screen.getByRole('button', { name: /Applica alla sessione/i }));

      const saved: MetconResultLog = onSave.mock.calls[0][0];
      expect(saved.type).toBe('rounds_cap');
      expect(saved.targetRounds).toBe(4);
      expect(saved.timeCapSec).toBe(720);
    });

    it('6. Switch For Time (5 giri) -> AMRAP -> For Time non perde il targetRounds valido', () => {
      const existing = makeMetconLog({
        type: 'for_time',
        targetRounds: 5,
        timeCapSec: 900
      });
      const onSave = vi.fn();

      renderWithProviders(
        <MetconWorkspaceModal
          isOpen
          contextMode="executed"
          onClose={() => {}}
          existingMetcon={existing}
          onUpdateActiveSessionMetcon={onSave}
        />
      );

      const select = screen.getByTestId('workspace-editor-protocol-select');
      fireEvent.change(select, { target: { value: 'amrap' } });
      fireEvent.change(select, { target: { value: 'for_time' } });
      fireEvent.click(screen.getByRole('button', { name: /Applica alla sessione/i }));

      const saved: MetconResultLog = onSave.mock.calls[0][0];
      expect(saved.type).toBe('for_time');
      expect(saved.targetRounds).toBe(5);
    });
  });

  // =========================================================================
  // PARTE A — R2 CLOSURE GATE B: MetconWorkspaceModal EMOM badge
  // =========================================================================
  describe('R2 Closure Gate B — MetconWorkspaceModal badge EMOM all_movements / alternating_station', () => {
    const renderGeneratorWithMock = (mockResult: metconGenerator.GeneratedMetcon) => {
      writePersistedMetconInventory(createMetconInventoryFromPreset('full_gym'));
      vi.spyOn(metconGenerator, 'generateRandomMetcon').mockReturnValue(mockResult);
      renderWithProviders(
        <MetconWorkspaceModal
          isOpen
          contextMode="standalone"
          onClose={() => {}}
        />
      );
      const dialog = screen.getByRole('dialog', { name: /Metcon/i });
      fireEvent.click(within(dialog).getByRole('button', { name: /Genera proposta/i }));
    };

    const baseEmom = (
      overrides: Partial<metconGenerator.GeneratedMetcon>
    ): metconGenerator.GeneratedMetcon => ({
      id: 'gen_emom_test',
      title: 'EMOM Badge Test',
      type: 'emom',
      durationMin: 10,
      timeCapSec: 600,
      emomIntervalSec: 60,
      functionalMovements: makeMovements(3),
      allMovements: makeMovements(3),
      instructions: 'Test EMOM',
      status: 'complete',
      ...overrides
    });

    it('mostra "10 intervalli" senza "rotazioni" per emomMode=all_movements', () => {
      renderGeneratorWithMock(
        baseEmom({
          emomMode: 'all_movements',
          targetRounds: 10,
          emomTotalIntervals: 10
        })
      );
      const metaText = screen.getByTestId('workspace-proposal-meta').textContent || '';
      expect(metaText).toContain('10 intervalli');
      expect(metaText).not.toMatch(/rotazioni/i);
      expect(metaText).toContain('Tutti i movimenti');
    });

    it('mostra "4 rotazioni · 12 intervalli" per emomMode=alternating_station', () => {
      renderGeneratorWithMock(
        baseEmom({
          emomMode: 'alternating_station',
          targetRounds: 4,
          emomTotalIntervals: 12,
          durationMin: 12,
          timeCapSec: 720
        })
      );
      const metaText = screen.getByTestId('workspace-proposal-meta').textContent || '';
      expect(metaText).toContain('4 rotazioni');
      expect(metaText).toContain('12 intervalli');
      expect(metaText).toContain('A rotazione');
    });

    it('usa il fallback corretto quando emomTotalIntervals è assente in entrambe le modalità', () => {
      renderGeneratorWithMock(
        baseEmom({
          emomMode: 'all_movements',
          targetRounds: 8,
          emomTotalIntervals: undefined
        })
      );
      let metaText = screen.getByTestId('workspace-proposal-meta').textContent || '';
      expect(metaText).toContain('8 intervalli');
      expect(metaText).not.toMatch(/rotazioni/i);

      cleanup();
      vi.restoreAllMocks();

      renderGeneratorWithMock(
        baseEmom({
          emomMode: 'alternating_station',
          targetRounds: 3,
          emomTotalIntervals: undefined
        })
      );
      metaText = screen.getByTestId('workspace-proposal-meta').textContent || '';
      expect(metaText).toContain('3 rotazioni');
      expect(metaText).toContain('9 intervalli');
    });

    it('corregge visivamente un emomTotalIntervals incoerente rispetto a emomMode e targetRounds', () => {
      renderGeneratorWithMock(
        baseEmom({
          emomMode: 'all_movements',
          targetRounds: 10,
          emomTotalIntervals: 30
        })
      );
      let metaText = screen.getByTestId('workspace-proposal-meta').textContent || '';
      expect(metaText).toContain('10 intervalli');
      expect(metaText).not.toMatch(/30 intervalli/i);

      cleanup();
      vi.restoreAllMocks();

      renderGeneratorWithMock(
        baseEmom({
          emomMode: 'alternating_station',
          targetRounds: 3,
          emomTotalIntervals: 3
        })
      );
      metaText = screen.getByTestId('workspace-proposal-meta').textContent || '';
      expect(metaText).toContain('3 rotazioni');
      expect(metaText).toContain('9 intervalli');
    });
  });

  // =========================================================================
  // PARTE B — computeStopwatchUpSnapshot (helper condiviso For Time / RFT)
  // =========================================================================
  describe('computeStopwatchUpSnapshot — helper condiviso stopwatch_up', () => {
    it('supporta for_time e rounds_for_time mantenendo protocolKind distinti', () => {
      const ft = computeStopwatchUpSnapshot({
        protocolKind: 'for_time',
        elapsedSec: 0,
        timeCapSec: 600,
        targetRounds: 5,
        roundsCompleted: 0
      });
      expect(ft.ok).toBe(true);
      if (ft.ok) {
        expect(ft.value.protocolKind).toBe('for_time');
        expect(ft.value.timerStrategy).toBe('stopwatch_up');
        expect(ft.value.timerOutcome).toBe('not_started');
        expect(ft.value.remainingCapSec).toBe(600);
      }

      const rft = computeStopwatchUpSnapshot({
        protocolKind: 'rounds_for_time',
        elapsedSec: 245,
        timeCapSec: 600,
        targetRounds: 5,
        roundsCompleted: 5
      });
      expect(rft.ok).toBe(true);
      if (rft.ok) {
        expect(rft.value.protocolKind).toBe('rounds_for_time');
        expect(rft.value.timerStrategy).toBe('stopwatch_up');
        expect(rft.value.isTargetReached).toBe(true);
        expect(rft.value.isCapReached).toBe(false);
        expect(rft.value.timerOutcome).toBe('protocol_finished');
        expect(rft.value.finishedBeforeCap).toBe(true);
      }
    });

    it('gestisce cap raggiunto, stato running e assenza di cap', () => {
      const capped = computeStopwatchUpSnapshot({
        protocolKind: 'rounds_for_time',
        elapsedSec: 600,
        timeCapSec: 600,
        targetRounds: 5,
        roundsCompleted: 3
      });
      expect(capped.ok).toBe(true);
      if (capped.ok) {
        expect(capped.value.isCapReached).toBe(true);
        expect(capped.value.remainingCapSec).toBe(0);
        expect(capped.value.timerOutcome).toBe('time_cap_reached');
        expect(capped.value.finishedBeforeCap).toBe(false);
      }

      const noCapDone = computeStopwatchUpSnapshot({
        protocolKind: 'for_time',
        elapsedSec: 320,
        targetRounds: 3,
        roundsCompleted: 3
      });
      expect(noCapDone.ok).toBe(true);
      if (noCapDone.ok) {
        expect(noCapDone.value.timeCapSec).toBeUndefined();
        expect(noCapDone.value.remainingCapSec).toBeUndefined();
        expect(noCapDone.value.timerOutcome).toBe('protocol_finished');
        expect(noCapDone.value.finishedBeforeCap).toBe(true);
      }
    });

    it('rifiuta protocolli non stopwatch_up e parametri non validi', () => {
      expect(
        computeStopwatchUpSnapshot({
          protocolKind: 'amrap' as 'for_time',
          elapsedSec: 10
        }).ok
      ).toBe(false);
      expect(
        computeStopwatchUpSnapshot({ protocolKind: 'for_time', elapsedSec: -1 }).ok
      ).toBe(false);
      expect(
        computeStopwatchUpSnapshot({
          protocolKind: 'for_time',
          elapsedSec: 10,
          timeCapSec: 0
        }).ok
      ).toBe(false);
      expect(
        computeStopwatchUpSnapshot({
          protocolKind: 'rounds_for_time',
          elapsedSec: 10,
          targetRounds: 2.5
        }).ok
      ).toBe(false);
      expect(
        computeStopwatchUpSnapshot({
          protocolKind: 'rounds_for_time',
          elapsedSec: 10,
          roundsCompleted: -1
        }).ok
      ).toBe(false);
    });
  });

  // =========================================================================
  // PARTE B — deriveMetconTimerOutcome & resolveMetconCompletionRecord
  // =========================================================================
  describe('deriveMetconTimerOutcome & resolveMetconCompletionRecord', () => {
    it('mantiene pausa come running e rispetta interrupted esplicito solo quando fermo', () => {
      const paused = makeMetconLog({
        type: 'emom',
        targetRounds: 3,
        emomIntervalSec: 60,
        emomMode: 'all_movements',
        elapsedTimeSec: 45,
        activeTimerStartedAt: undefined,
        executionStatus: 'started'
      });
      expect(deriveMetconTimerOutcome(paused)).toBe('running');

      const interrupted = makeMetconLog({
        ...paused,
        completionRecord: {
          timerOutcome: 'interrupted',
          completionState: 'unverified',
          evidenceKind: 'insufficient_evidence',
          manualConfirmationApplied: false
        }
      });
      expect(deriveMetconTimerOutcome(interrupted)).toBe('interrupted');
      expect(resolveMetconCompletionRecord(interrupted)).toMatchObject({
        timerOutcome: 'interrupted',
        completionState: 'unverified',
        evidenceKind: 'insufficient_evidence',
        manualConfirmationApplied: false
      });
      expect(
        resolveMetconCompletionRecord(interrupted, Date.now(), {
          userConfirmedComplete: true
        })
      ).toMatchObject({
        timerOutcome: 'interrupted',
        completionState: 'completed',
        evidenceKind: 'user_confirmed',
        manualConfirmationApplied: true
      });
    });

    it('distingue For Time completato prima del cap, cap raggiunto parziale e cap senza target', () => {
      const ftDone = makeMetconLog({
        type: 'for_time',
        targetRounds: 5,
        roundsCompleted: 5,
        timeCapSec: 600,
        elapsedTimeSec: 420,
        finishedBeforeCap: true
      });
      expect(resolveMetconCompletionRecord(ftDone)).toMatchObject({
        timerOutcome: 'protocol_finished',
        completionState: 'completed',
        evidenceKind: 'objective_complete',
        finishedBeforeCap: true
      });

      const ftPartial = makeMetconLog({
        type: 'for_time',
        targetRounds: 5,
        roundsCompleted: 3,
        timeCapSec: 600,
        elapsedTimeSec: 600
      });
      expect(
        resolveMetconCompletionRecord(ftPartial, Date.now(), {
          userConfirmedComplete: true
        })
      ).toMatchObject({
        timerOutcome: 'time_cap_reached',
        completionState: 'partial',
        evidenceKind: 'objective_incomplete',
        finishedBeforeCap: false,
        manualConfirmationApplied: false
      });

      const ftNoTarget = makeMetconLog({
        type: 'for_time',
        targetRounds: undefined,
        roundsCompleted: 2,
        timeCapSec: 600,
        elapsedTimeSec: 600
      });
      expect(resolveMetconCompletionRecord(ftNoTarget)).toMatchObject({
        timerOutcome: 'time_cap_reached',
        completionState: 'unverified',
        evidenceKind: 'insufficient_evidence'
      });
    });

    it('AMRAP e Rounds Cap non passano targetRounds al resolver e distinguono 0 lavoro vs lavoro positivo', () => {
      const amrapZero = makeMetconLog({
        type: 'amrap',
        timeCapSec: 480,
        elapsedTimeSec: 480,
        roundsCompleted: 0,
        partialReps: 0
      });
      expect(resolveMetconCompletionRecord(amrapZero)).toMatchObject({
        timerOutcome: 'protocol_finished',
        completionState: 'unverified',
        evidenceKind: 'insufficient_evidence'
      });

      const amrapWork = makeMetconLog({
        ...amrapZero,
        roundsCompleted: 4,
        partialReps: 7
      });
      expect(resolveMetconCompletionRecord(amrapWork)).toMatchObject({
        timerOutcome: 'protocol_finished',
        completionState: 'completed',
        evidenceKind: 'objective_complete'
      });

      const roundsCapZeroWithRef = makeMetconLog({
        type: 'rounds_cap',
        targetRounds: 3,
        timeCapSec: 600,
        elapsedTimeSec: 600,
        roundsCompleted: 0,
        partialReps: 0
      });
      const rec = resolveMetconCompletionRecord(roundsCapZeroWithRef);
      expect(rec.timerOutcome).toBe('time_cap_reached');
      expect(rec.completionState).toBe('partial');
      expect(rec.evidenceKind).toBe('objective_incomplete');
      expect(rec.targetRounds).toBe(3);
      expect(rec.finishedBeforeCap).toBe(false);
    });

    it('EMOM/Tabata finiti restano unverified finché non confermati; config invalide non terminano', () => {
      const emomDone = makeMetconLog({
        type: 'emom',
        targetRounds: 3,
        emomIntervalSec: 60,
        emomMode: 'all_movements',
        elapsedTimeSec: 180
      });
      expect(resolveMetconCompletionRecord(emomDone)).toMatchObject({
        timerOutcome: 'protocol_finished',
        completionState: 'unverified',
        evidenceKind: 'insufficient_evidence'
      });
      expect(
        resolveMetconCompletionRecord(emomDone, Date.now(), {
          userConfirmedComplete: true
        })
      ).toMatchObject({
        timerOutcome: 'protocol_finished',
        completionState: 'completed',
        evidenceKind: 'user_confirmed',
        manualConfirmationApplied: true
      });

      const invalidEmom = makeMetconLog({
        type: 'emom',
        targetRounds: 0,
        emomIntervalSec: 60,
        elapsedTimeSec: 180
      });
      expect(deriveMetconTimerOutcome(invalidEmom)).toBe('running');

      const invalidTabata = makeMetconLog({
        type: 'tabata',
        targetRounds: -2,
        elapsedTimeSec: 180
      });
      expect(deriveMetconTimerOutcome(invalidTabata)).toBe('running');
    });
  });

  // =========================================================================
  // PARTE B — Runtime UI (MetconSection) & WorkoutContext lifecycle
  // =========================================================================
  describe('Runtime UI & WorkoutContext lifecycle', () => {
    it('gestisce start, pausa (running), interruzione esplicita, conferma manuale e reset in MetconSection', () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-12-26T10:00:00.000Z'));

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

      const { container } = render(
        <Controlled
          initial={makeMetconLog({
            type: 'emom',
            targetRounds: 4,
            emomIntervalSec: 60,
            emomMode: 'all_movements'
          })}
        />
      );

      const getRoot = () => container.querySelector('[data-timer-outcome]')!;
      expect(getRoot().getAttribute('data-timer-outcome')).toBe('not_started');

      // Start
      fireEvent.click(screen.getByRole('button', { name: /Avvia Timer EMOM/i }));
      act(() => {
        vi.advanceTimersByTime(30_000);
      });
      expect(getRoot().getAttribute('data-timer-outcome')).toBe('running');

      // Pause -> resta running, NON interrupted
      fireEvent.click(screen.getByRole('button', { name: /Pausa EMOM/i }));
      expect(getRoot().getAttribute('data-timer-outcome')).toBe('running');
      expect(screen.getByTestId('metcon-paused-interrupt-bar')).toBeInTheDocument();

      // Interruzione esplicita -> interrupted / unverified
      fireEvent.click(screen.getByRole('button', { name: 'Interrompi' }));
      expect(getRoot().getAttribute('data-timer-outcome')).toBe('interrupted');
      expect(getRoot().getAttribute('data-completion-state')).toBe('unverified');
      expect(screen.getByTestId('metcon-interrupted-banner')).toBeInTheDocument();

      // Conferma manuale -> user_confirmed
      fireEvent.click(screen.getByRole('button', { name: 'Conferma completamento' }));
      expect(getRoot().getAttribute('data-completion-state')).toBe('completed');
      expect(getRoot().getAttribute('data-evidence-kind')).toBe('user_confirmed');
      expect(screen.queryByRole('button', { name: 'Conferma completamento' })).not.toBeInTheDocument();

      // Reset -> azzera completionRecord
      fireEvent.click(screen.getByRole('button', { name: 'Azzera timer Metcon' }));
      fireEvent.click(screen.getByRole('button', { name: 'Conferma azzeramento' }));
      expect(getRoot().getAttribute('data-timer-outcome')).toBe('not_started');
      expect(getRoot().getAttribute('data-completion-state')).toBe('unverified');
    });

    it('For Time interrotto con lavoro parziale rifiuta la conferma manuale', () => {
      const Controlled: React.FC = () => {
        const [log, setLog] = React.useState(
          makeMetconLog({
            type: 'for_time',
            targetRounds: 5,
            roundsCompleted: 2,
            timeCapSec: 600,
            elapsedTimeSec: 180,
            executionStatus: 'started'
          })
        );
        return (
          <MetconSection
            metconLog={log}
            onUpdate={updater => setLog(prev => updater(prev))}
            onOpenCustomizer={() => {}}
          />
        );
      };

      const { container } = render(<Controlled />);
      fireEvent.click(screen.getByRole('button', { name: 'Interrompi' }));
      const root = container.querySelector('[data-timer-outcome]')!;
      expect(root.getAttribute('data-timer-outcome')).toBe('interrupted');
      expect(root.getAttribute('data-completion-state')).toBe('partial');
      expect(root.getAttribute('data-evidence-kind')).toBe('objective_incomplete');
      expect(screen.queryByRole('button', { name: 'Conferma completamento' })).not.toBeInTheDocument();
    });

    it('AMRAP terminato con 0 lavoro mostra stato unverified, blocca modifiche punteggio in UI e risolve objective_complete a livello dominio con lavoro positivo', () => {
      const expiredEmptyLog = makeMetconLog({
        type: 'amrap',
        timeCapSec: 300,
        elapsedTimeSec: 300,
        roundsCompleted: 0,
        partialReps: 0
      });
      const Controlled: React.FC = () => {
        const [log, setLog] = React.useState(expiredEmptyLog);
        return (
          <MetconSection
            metconLog={log}
            onUpdate={updater => setLog(prev => updater(prev))}
            onOpenCustomizer={() => {}}
          />
        );
      };

      const { container } = render(<Controlled />);
      const root = container.querySelector('[data-timer-outcome]')!;
      expect(screen.getByText('Finestra AMRAP terminata — nessun lavoro registrato')).toBeInTheDocument();
      expect(root.getAttribute('data-completion-state')).toBe('unverified');
      expect(root.getAttribute('data-execution-phase')).toBe('expired');

      // Fase 2: dopo la scadenza i normali controlli di punteggio restano disabilitati
      const addRoundBtn = screen.getByRole('button', { name: /\+1 Giro Completo/i });
      expect(addRoundBtn).toBeDisabled();
      fireEvent.click(addRoundBtn);
      expect(root.getAttribute('data-completion-state')).toBe('unverified');

      // Invariante di dominio preservata: lavoro positivo a cap scaduto -> objective_complete
      const resolvedWithWork = resolveMetconCompletionRecord({
        ...expiredEmptyLog,
        roundsCompleted: 1
      });
      expect(resolvedWithWork.completionState).toBe('completed');
      expect(resolvedWithWork.evidenceKind).toBe('objective_complete');
    });

    it('WorkoutContext marca For Time al Time Cap come partial e la chiusura anticipata come interrupted senza bloccare il salvataggio', () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-12-26T11:00:00.000Z'));

      let workoutRef: ReturnType<typeof useWorkout> | null = null;
      const Harness: React.FC = () => {
        const workout = useWorkout();
        workoutRef = workout;
        return (
          <div>
            <button
              type="button"
              onClick={() =>
                workout.startMetconWorkout(
                  makeMetconLog({
                    type: 'for_time',
                    targetRounds: 5,
                    roundsCompleted: 2,
                    timeCapSec: 60,
                    elapsedTimeSec: 0
                  })
                )
              }
            >
              Start FT
            </button>
            <button
              type="button"
              onClick={() =>
                workout.startMetconWorkout(
                  makeMetconLog({
                    type: 'emom',
                    targetRounds: 4,
                    emomIntervalSec: 60,
                    emomMode: 'all_movements',
                    elapsedTimeSec: 0
                  })
                )
              }
            >
              Start EMOM
            </button>
            <button type="button" onClick={() => workout.finishWorkout()}>
              Finish Session
            </button>
            {workout.activeSession && <ActiveWorkoutView />}
          </div>
        );
      };

      renderWithProviders(<Harness />);

      // 1. For Time raggiunge Time Cap in background
      fireEvent.click(screen.getByText('Start FT'));
      fireEvent.click(screen.getByText('Metcon'));
      fireEvent.click(screen.getByRole('button', { name: /Avvia Cronometro/i }));
      act(() => {
        vi.advanceTimersByTime(60_000);
      });
      expect(workoutRef!.activeSession?.metconLog?.completionRecord).toMatchObject({
        timerOutcome: 'time_cap_reached',
        completionState: 'partial',
        evidenceKind: 'objective_incomplete',
        finishedBeforeCap: false
      });
      expect(screen.getByText('Time Cap raggiunto (1:00)')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Conferma completamento' })).not.toBeInTheDocument();

      // 2. Chiusura anticipata seduta EMOM in corso -> salva sessione e marca interrupted
      fireEvent.click(screen.getByText('Start EMOM'));
      fireEvent.click(screen.getByRole('button', { name: /Avvia Timer EMOM/i }));
      act(() => {
        vi.advanceTimersByTime(45_000);
      });
      fireEvent.click(screen.getByText('Finish Session'));
      const savedSession = workoutRef!.sessionLogs[0];
      expect(savedSession).toBeDefined();
      expect(savedSession.completed).toBe(true);
      expect(savedSession.metconLog?.elapsedTimeSec).toBe(45);
      expect(savedSession.metconLog?.completionRecord).toMatchObject({
        timerOutcome: 'interrupted',
        completionState: 'unverified',
        evidenceKind: 'insufficient_evidence',
        manualConfirmationApplied: false
      });
    });
  });

  // =========================================================================
  // Regressione legacy & Backup round-trip
  // =========================================================================
  describe('Compatibilità legacy e Backup round-trip', () => {
    it('legge MetconResultLog legacy senza completionRecord e preserva completionRecord in backup v1 invariato', () => {
      const legacyLog = makeMetconLog({
        type: 'emom',
        targetRounds: 5,
        emomIntervalSec: 60,
        emomMode: 'all_movements',
        elapsedTimeSec: 300
      });
      expect(legacyLog.completionRecord).toBeUndefined();
      expect(resolveMetconCompletionRecord(legacyLog)).toMatchObject({
        timerOutcome: 'protocol_finished',
        completionState: 'unverified',
        evidenceKind: 'insufficient_evidence'
      });

      const sessionWithRecord: WorkoutSessionLog = {
        id: 'sess_r3_backup',
        routineId: 'metcon_standalone',
        routineTitle: 'EMOM Backup Test',
        date: '2026-12-26T10:00:00.000Z',
        startTime: 1766743200000,
        durationSec: 300,
        completed: true,
        exerciseLogs: [],
        totalActualRestSec: 0,
        averageRestSec: 0,
        restPeriods: [],
        metconLog: {
          ...legacyLog,
          executionStatus: 'completed',
          completionRecord: {
            timerOutcome: 'protocol_finished',
            completionState: 'completed',
            evidenceKind: 'user_confirmed',
            manualConfirmationApplied: true
          }
        }
      };

      const exported = createBackupExport({
        routines: DEFAULT_WEEKLY_ROUTINES,
        variants: INITIAL_EXERCISE_VARIANTS,
        variantWeights: {},
        sessionLogs: [sessionWithRecord],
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
        timerOutcome: 'protocol_finished',
        completionState: 'completed',
        evidenceKind: 'user_confirmed',
        manualConfirmationApplied: true
      });
    });
  });
});
