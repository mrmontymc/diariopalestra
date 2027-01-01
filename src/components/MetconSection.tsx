import React, { useState, useEffect, useRef } from 'react';
import { MetconResultLog } from '../types/workout';
import {
  Play,
  Pause,
  RotateCcw,
  Flame,
  CheckCircle2,
  SlidersHorizontal,
  Plus,
  Minus,
  Check,
  FastForward,
  AlertTriangle
} from 'lucide-react';
import { playShortBeep, playTimerFinishBeep } from '../utils/audio';
import {
  getEffectiveMetconTimeCapSec,
  hasMetconExecutionProgress,
  resolveMetconCompletionRecord,
  resolveMetconElapsedSec
} from '../utils/calorieCalculator';
import {
  AMRAP_DEFAULT_DURATION_SEC,
  ROUNDS_CAP_DEFAULT_WINDOW_SEC,
  formatEmomDurationLabel,
  formatMetconMovementMeta,
  getEmomIntervalSnapshot,
  resolveEmomTimingForRuntime,
  resolveTabataTimingForRuntime,
  tryComputeTabataSnapshot
} from '../utils/metconTiming';
import {
  advanceIntervalStateByTime,
  buildIntervalExecutionPlan,
  confirmPrescriptionStation,
  countCompletedIntervalStations,
  createInitialIntervalExecutionState,
  getIntervalNextStationPreview,
  getStationDisplayLabel,
  pauseIntervalState,
  resetIntervalState,
  skipCurrentIntervalStep,
  startOrResumeIntervalState
} from '../utils/intervalEngine';
import {
  resolveEmomSkipTransition,
  resolveMetconExecutionGuards
} from '../utils/metconExecutionGuards';

interface MetconSectionProps {
  metconLog: MetconResultLog;
  onUpdate: (updater: (prev: MetconResultLog) => MetconResultLog) => void;
  onOpenCustomizer: () => void;
}

export const MetconSection: React.FC<MetconSectionProps> = ({
  metconLog,
  onUpdate,
  onOpenCustomizer
}) => {
  const isRunning = Boolean(metconLog.activeTimerStartedAt);
  const [tickNow, setTickNow] = useState(() => Date.now());
  const [confirmReset, setConfirmReset] = useState(false);

  const movements = Array.isArray(metconLog.movements) ? metconLog.movements : [];
  const exerciseCount = movements.length;
  const targetRounds =
    typeof metconLog.targetRounds === 'number' && Number.isFinite(metconLog.targetRounds)
      ? metconLog.targetRounds
      : 3;
  const effectiveCapSec = getEffectiveMetconTimeCapSec(metconLog);
  const amrapCapSec = effectiveCapSec ?? AMRAP_DEFAULT_DURATION_SEC;
  const roundsCapSec = effectiveCapSec ?? ROUNDS_CAP_DEFAULT_WINDOW_SEC;
  const emomTimingResult =
    metconLog.type === 'emom' ? resolveEmomTimingForRuntime(metconLog) : null;
  const emomTiming = emomTimingResult?.ok ? emomTimingResult.value : null;
  const emomTimingError =
    emomTimingResult && !emomTimingResult.ok ? emomTimingResult.error : null;
  const intervalSec = emomTiming ? emomTiming.intervalSec : 60;
  const totalEmomIntervals = emomTiming ? emomTiming.totalIntervals : 0;
  const totalEmomDurationSec = emomTiming ? emomTiming.totalDurationSec : 0;
  const effectiveEmomRounds = emomTiming ? emomTiming.targetRounds : targetRounds;
  const isAllMovementsEmom = emomTiming?.effectiveMode === 'all_movements';

  const tabataTimingResult =
    metconLog.type === 'tabata' ? resolveTabataTimingForRuntime(metconLog) : null;
  const tabataTiming = tabataTimingResult?.ok ? tabataTimingResult.value : null;
  const tabataTimingError =
    tabataTimingResult && !tabataTimingResult.ok ? tabataTimingResult.error : null;

  const guards = resolveMetconExecutionGuards(metconLog, tickNow);
  const elapsedSec = guards.elapsedSec;
  const completionRecord = guards.completionRecord;
  const tabataSnapshot =
    metconLog.type === 'tabata' && tabataTiming
      ? tryComputeTabataSnapshot(metconLog, elapsedSec)
      : null;

  const intervalPlanResult =
    metconLog.type === 'interval'
      ? metconLog.intervalSequence
        ? buildIntervalExecutionPlan(metconLog.intervalSequence)
        : null
      : null;
  const intervalPlan = intervalPlanResult?.ok ? intervalPlanResult.value : null;
  const intervalPlanError =
    metconLog.type === 'interval'
      ? !metconLog.intervalSequence
        ? 'Sequenza INTERVAL mancante.'
        : intervalPlanResult && !intervalPlanResult.ok
        ? intervalPlanResult.error
        : null
      : null;
  const baseIntervalState = intervalPlan
    ? metconLog.intervalState ?? createInitialIntervalExecutionState(intervalPlan)
    : null;
  const liveIntervalState =
    intervalPlan && baseIntervalState
      ? isRunning && (baseIntervalState.phase === 'work' || baseIntervalState.phase === 'rest')
        ? advanceIntervalStateByTime(
            intervalPlan,
            baseIntervalState.phaseStartedAtMs
              ? baseIntervalState
              : { ...baseIntervalState, phaseStartedAtMs: metconLog.activeTimerStartedAt },
            tickNow
          )
        : baseIntervalState
      : null;
  const currentIntervalStep =
    intervalPlan &&
    liveIntervalState &&
    liveIntervalState.cursorIndex >= 0 &&
    liveIntervalState.cursorIndex < intervalPlan.steps.length
      ? intervalPlan.steps[liveIntervalState.cursorIndex]
      : null;
  const nextIntervalStation =
    intervalPlan && liveIntervalState
      ? getIntervalNextStationPreview(intervalPlan, liveIntervalState)
      : null;
  const intervalCounts = countCompletedIntervalStations(liveIntervalState ?? undefined);

  // Resync visual clock immediately whenever timer state changes (mount, resume, pause, reset)
  useEffect(() => {
    setTickNow(Date.now());
  }, [
    metconLog.activeTimerStartedAt,
    metconLog.elapsedTimeSec,
    metconLog.type,
    metconLog.intervalState?.cursorIndex,
    metconLog.intervalState?.phase
  ]);

  // Clear pending reset confirmation if the protocol changes underneath
  useEffect(() => {
    setConfirmReset(false);
  }, [metconLog.type]);

  // Pure local visual ticker when running (WorkoutContext handles background cap stop, audio cues & persistence without unmount pause)
  useEffect(() => {
    if (!isRunning) return;

    const syncClock = () => {
      setTickNow(Date.now());
    };

    syncClock();
    const interval = window.setInterval(syncClock, 250);

    const handleVisibilityOrFocus = () => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        syncClock();
      }
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('focus', handleVisibilityOrFocus);
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    }

    return () => {
      window.clearInterval(interval);
      if (typeof window !== 'undefined') {
        window.removeEventListener('focus', handleVisibilityOrFocus);
      }
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      }
    };
  }, [isRunning]);

  // Sync elapsed seconds to metconLog on discrete Start / Pause
  const toggleTimer = () => {
    const nowMs = Date.now();
    setTickNow(nowMs);
    setConfirmReset(false);

    if (metconLog.type === 'interval') {
      if (!intervalPlan) return;
      if (isRunning) {
        if (!guards.canPause) return;
        onUpdate(prev => {
          const prevGuards = resolveMetconExecutionGuards(prev, nowMs);
          if (!prev.activeTimerStartedAt || !prevGuards.canPause) return prev;
          const planRes = prev.intervalSequence
            ? buildIntervalExecutionPlan(prev.intervalSequence)
            : null;
          if (!planRes || !planRes.ok) return prev;
          const prevBase = prev.intervalState ?? createInitialIntervalExecutionState(planRes.value);
          const aligned =
            (prevBase.phase === 'work' || prevBase.phase === 'rest') && !prevBase.phaseStartedAtMs
              ? { ...prevBase, phaseStartedAtMs: prev.activeTimerStartedAt }
              : prevBase;
          const pausedState = pauseIntervalState(planRes.value, aligned, nowMs);
          return {
            ...prev,
            elapsedTimeSec: resolveMetconElapsedSec(prev, nowMs),
            activeTimerStartedAt: undefined,
            intervalState: pausedState
          };
        });
      } else {
        if (!guards.canStartOrResume) return;
        onUpdate(prev => {
          const prevGuards = resolveMetconExecutionGuards(prev, nowMs);
          if (prev.activeTimerStartedAt || !prevGuards.canStartOrResume) return prev;
          const planRes = prev.intervalSequence
            ? buildIntervalExecutionPlan(prev.intervalSequence)
            : null;
          if (!planRes || !planRes.ok) return prev;
          const prevBase = prev.intervalState ?? createInitialIntervalExecutionState(planRes.value);
          if (prevBase.phase === 'completed' || prevBase.phase === 'awaiting_prescription') {
            return prev;
          }
          const resumedState = startOrResumeIntervalState(planRes.value, prevBase, nowMs);
          const shouldStartTimer =
            resumedState.phase === 'work' || resumedState.phase === 'rest';
          return {
            ...prev,
            activeTimerStartedAt: shouldStartTimer ? nowMs : undefined,
            executionStatus: 'started',
            intervalState: resumedState
          };
        });
      }
      return;
    }

    if (isRunning) {
      if (!guards.canPause) return;
      onUpdate(prev => {
        const prevGuards = resolveMetconExecutionGuards(prev, nowMs);
        if (!prev.activeTimerStartedAt || !prevGuards.canPause) return prev;
        return {
          ...prev,
          elapsedTimeSec: resolveMetconElapsedSec(prev, nowMs),
          activeTimerStartedAt: undefined
        };
      });
    } else {
      if (!guards.canStartOrResume) return;
      onUpdate(prev => {
        const prevGuards = resolveMetconExecutionGuards(prev, nowMs);
        if (prev.activeTimerStartedAt || !prevGuards.canStartOrResume) return prev;
        return {
          ...prev,
          activeTimerStartedAt: nowMs,
          executionStatus: 'started'
        };
      });
    }
  };

  const handleConfirmIntervalStation = () => {
    if (!intervalPlan || !guards.canConfirmIntervalStation) return;
    const nowMs = Date.now();
    setTickNow(nowMs);
    setConfirmReset(false);
    playShortBeep(880, 0.12);
    onUpdate(prev => {
      const prevGuards = resolveMetconExecutionGuards(prev, nowMs);
      if (!prevGuards.canConfirmIntervalStation) return prev;
      const planRes = prev.intervalSequence
        ? buildIntervalExecutionPlan(prev.intervalSequence)
        : null;
      if (!planRes || !planRes.ok) return prev;
      const prevBase = prev.intervalState ?? createInitialIntervalExecutionState(planRes.value);
      const nextState = confirmPrescriptionStation(planRes.value, prevBase, nowMs, true);
      if (nextState === prevBase) return prev;
      const hasTimedRunning =
        (nextState.phase === 'work' || nextState.phase === 'rest') &&
        Boolean(nextState.phaseStartedAtMs);
      const nextMetcon: MetconResultLog = {
        ...prev,
        elapsedTimeSec: resolveMetconElapsedSec(prev, nowMs),
        activeTimerStartedAt: hasTimedRunning ? nowMs : undefined,
        executionStatus: nextState.phase === 'completed' ? 'completed' : 'started',
        intervalState: nextState
      };
      if (nextState.phase === 'completed') {
        playTimerFinishBeep();
      }
      const nextCompletion =
        nextState.phase === 'completed' || prev.completionRecord
          ? resolveMetconCompletionRecord(nextMetcon, nowMs)
          : undefined;
      return {
        ...nextMetcon,
        ...(nextCompletion ? { completionRecord: nextCompletion } : {})
      };
    });
  };

  const handleSkipIntervalStep = () => {
    if (!intervalPlan || !guards.canSkipIntervalStep) return;
    const nowMs = Date.now();
    setTickNow(nowMs);
    setConfirmReset(false);
    onUpdate(prev => {
      const prevGuards = resolveMetconExecutionGuards(prev, nowMs);
      if (!prevGuards.canSkipIntervalStep) return prev;
      const planRes = prev.intervalSequence
        ? buildIntervalExecutionPlan(prev.intervalSequence)
        : null;
      if (!planRes || !planRes.ok) return prev;
      const prevBase = prev.intervalState ?? createInitialIntervalExecutionState(planRes.value);
      const wasRunning = Boolean(prev.activeTimerStartedAt);
      const aligned =
        wasRunning && (prevBase.phase === 'work' || prevBase.phase === 'rest')
          ? advanceIntervalStateByTime(
              planRes.value,
              prevBase.phaseStartedAtMs
                ? prevBase
                : { ...prevBase, phaseStartedAtMs: prev.activeTimerStartedAt },
              nowMs
            )
          : prevBase;
      if (aligned.phase === 'completed') return prev;
      const nextState = skipCurrentIntervalStep(planRes.value, aligned, nowMs, wasRunning);
      const hasTimedRunning =
        wasRunning &&
        (nextState.phase === 'work' || nextState.phase === 'rest') &&
        Boolean(nextState.phaseStartedAtMs);
      if (nextState.phase === 'completed') {
        playTimerFinishBeep();
      } else {
        playShortBeep(660, 0.1);
      }
      const nextMetcon: MetconResultLog = {
        ...prev,
        elapsedTimeSec: resolveMetconElapsedSec(prev, nowMs),
        activeTimerStartedAt: hasTimedRunning ? nowMs : undefined,
        executionStatus: 'started',
        intervalState: nextState
      };
      const nextCompletion =
        nextState.phase === 'completed' || prev.completionRecord
          ? resolveMetconCompletionRecord(nextMetcon, nowMs)
          : undefined;
      return {
        ...nextMetcon,
        ...(nextCompletion ? { completionRecord: nextCompletion } : {})
      };
    });
  };

  const handleInterruptMetcon = () => {
    if (!guards.canInterrupt) return;
    const nowMs = Date.now();
    setTickNow(nowMs);
    setConfirmReset(false);
    onUpdate(prev => {
      const prevGuards = resolveMetconExecutionGuards(prev, nowMs);
      if (!prevGuards.canInterrupt) return prev;
      let nextIntervalState = prev.intervalState;
      if (prev.type === 'interval' && prev.intervalSequence && prev.intervalState) {
        const { phaseStartedAtMs: _removed, ...restState } = prev.intervalState;
        nextIntervalState = restState;
      }
      const next: MetconResultLog = {
        ...prev,
        elapsedTimeSec: resolveMetconElapsedSec(prev, nowMs),
        activeTimerStartedAt: undefined,
        ...(nextIntervalState ? { intervalState: nextIntervalState } : {})
      };
      return {
        ...next,
        completionRecord: resolveMetconCompletionRecord(next, nowMs, {
          timerOutcomeOverride: 'interrupted'
        })
      };
    });
  };

  const handleConfirmManualCompletion = () => {
    if (!guards.canConfirmManualCompletion) return;
    const nowMs = Date.now();
    setTickNow(nowMs);
    onUpdate(prev => {
      const prevGuards = resolveMetconExecutionGuards(prev, nowMs);
      if (!prevGuards.canConfirmManualCompletion) {
        return prev;
      }
      return {
        ...prev,
        completionRecord: resolveMetconCompletionRecord(prev, nowMs, {
          userConfirmedComplete: true
        })
      };
    });
  };

  const executeReset = () => {
    setConfirmReset(false);
    setTickNow(Date.now());
    onUpdate(prev => {
      const freshIntervalState =
        prev.type === 'interval' && prev.intervalSequence
          ? resetIntervalState(prev.intervalSequence) ?? undefined
          : undefined;
      return {
        ...prev,
        elapsedTimeSec: 0,
        roundsCompleted: 0,
        partialReps: 0,
        finishedBeforeCap: false,
        activeTimerStartedAt: undefined,
        executionStatus: 'planned',
        completionRecord: undefined,
        ...(prev.type === 'interval' ? { intervalState: freshIntervalState } : {})
      };
    });
  };

  const hasExecutedWork =
    hasMetconExecutionProgress(metconLog, tickNow) ||
    metconLog.executionStatus === 'started' ||
    metconLog.executionStatus === 'completed';

  const resetTimer = () => {
    if (!hasExecutedWork) {
      executeReset();
      return;
    }
    setConfirmReset(v => !v);
  };

  const formatMinSec = (secs: number) => {
    const mins = Math.floor(secs / 60);
    const rem = secs % 60;
    return `${mins}:${rem < 10 ? '0' : ''}${rem}`;
  };

  // --- AMRAP Calculations ---
  const amrapRemainingSec = Math.max(0, amrapCapSec - elapsedSec);
  const isAmrapDone = elapsedSec >= amrapCapSec;

  // Quick set AMRAP Cap
  const setAmrapCapMinutes = (mins: number) => {
    if (!guards.canEditStructure) return;
    const nowMs = Date.now();
    setTickNow(nowMs);
    onUpdate(prev => {
      const prevGuards = resolveMetconExecutionGuards(prev, nowMs);
      if (!prevGuards.canEditStructure) return prev;
      const next: MetconResultLog = { ...prev, timeCapSec: mins * 60, finishedBeforeCap: false };
      if (!prev.completionRecord) return next;
      const nextRecord = resolveMetconCompletionRecord(next, nowMs, {
        userConfirmedComplete: false
      });
      return {
        ...next,
        completionRecord: nextRecord.timerOutcome === 'running' || nextRecord.timerOutcome === 'not_started'
          ? undefined
          : nextRecord
      };
    });
  };

  // --- Rounds Cap Calculations ---
  const roundsCapRemainingSec = Math.max(0, roundsCapSec - elapsedSec);
  const isRoundsCapDone = elapsedSec >= roundsCapSec;

  // --- EMOM Calculations ---
  const emomSnapshot = emomTiming ? getEmomIntervalSnapshot(emomTiming, elapsedSec) : null;
  const currentEmomInterval = emomSnapshot ? emomSnapshot.currentInterval : 1;
  const secondsLeftInCurrentInterval = emomSnapshot
    ? emomSnapshot.secondsLeftInCurrentInterval
    : intervalSec;
  const currentEmomExerciseIdx = emomSnapshot ? emomSnapshot.currentExerciseIndex : 0;
  const currentEmomRound = emomSnapshot ? emomSnapshot.currentRotation : 1;
  const activeEmomMovement = !isAllMovementsEmom ? movements[currentEmomExerciseIdx] : undefined;
  const nextEmomMovement =
    !isAllMovementsEmom && exerciseCount > 0
      ? movements[(currentEmomExerciseIdx + 1) % exerciseCount]
      : undefined;
  const emomProgressPercent = emomSnapshot ? emomSnapshot.progressPct : 0;
  const isEmomFinished = emomSnapshot ? emomSnapshot.isFinished : elapsedSec >= totalEmomDurationSec;

  // Skip to next interval in EMOM
  const handleSkipToNextEmomInterval = () => {
    if (!emomTiming || !guards.canSkipEmomInterval) return;
    const nowMs = Date.now();
    const expectedIntervalIdx = Math.floor(elapsedSec / intervalSec);
    const preview = resolveEmomSkipTransition(metconLog, nowMs, expectedIntervalIdx);
    if (!preview) return;
    setTickNow(nowMs);

    if (preview.reachedEnd) {
      playTimerFinishBeep();
    } else {
      playShortBeep(880, 0.1);
    }

    onUpdate(prev => {
      const transition = resolveEmomSkipTransition(prev, nowMs, expectedIntervalIdx);
      if (!transition) return prev;
      const next: MetconResultLog = {
        ...prev,
        elapsedTimeSec: transition.nextIntervalStartSec,
        activeTimerStartedAt: transition.reachedEnd
          ? undefined
          : prev.activeTimerStartedAt
          ? nowMs
          : undefined
      };
      return transition.reachedEnd
        ? {
            ...next,
            completionRecord: resolveMetconCompletionRecord(next, nowMs)
          }
        : next;
    });
  };

  // Set EMOM interval fraction (e.g. 30s, 45s, 60s, 90s, 120s)
  const setEmomIntervalFraction = (secs: number) => {
    if (!guards.canEditStructure) return;
    const nowMs = Date.now();
    setTickNow(nowMs);
    onUpdate(prev => {
      const prevGuards = resolveMetconExecutionGuards(prev, nowMs);
      if (!prevGuards.canEditStructure) return prev;
      const next: MetconResultLog = { ...prev, emomIntervalSec: secs };
      if (!prev.completionRecord) return next;
      const nextRecord = resolveMetconCompletionRecord(next, nowMs, {
        userConfirmedComplete: false
      });
      return {
        ...next,
        completionRecord:
          nextRecord.timerOutcome === 'running' || nextRecord.timerOutcome === 'not_started'
            ? undefined
            : nextRecord
      };
    });
  };

  // Adjust EMOM Target Rounds (M rounds x N exercises)
  const adjustEmomRounds = (delta: number) => {
    if (!guards.canEditStructure) return;
    const nowMs = Date.now();
    setTickNow(nowMs);
    onUpdate(prev => {
      const prevGuards = resolveMetconExecutionGuards(prev, nowMs);
      if (!prevGuards.canEditStructure) return prev;
      const prevTimingRes = resolveEmomTimingForRuntime(prev);
      const baseRounds = prevTimingRes.ok ? prevTimingRes.value.targetRounds : prev.targetRounds || 1;
      const newRounds = Math.max(1, baseRounds + delta);
      const next: MetconResultLog = { ...prev, targetRounds: newRounds };
      if (!prev.completionRecord) return next;
      const nextRecord = resolveMetconCompletionRecord(next, nowMs, {
        userConfirmedComplete: false
      });
      return {
        ...next,
        completionRecord:
          nextRecord.timerOutcome === 'running' || nextRecord.timerOutcome === 'not_started'
            ? undefined
            : nextRecord
      };
    });
  };

  // --- For Time Calculations ---
  const isForTimeDone =
    metconLog.type === 'for_time' &&
    (Boolean(metconLog.finishedBeforeCap) || metconLog.roundsCompleted >= targetRounds);
  const isForTimeCapReached =
    metconLog.type === 'for_time' &&
    !isForTimeDone &&
    Boolean(effectiveCapSec && elapsedSec >= effectiveCapSec);

  const handleForTimeRoundComplete = () => {
    if (!guards.canCompleteForTimeRound) return;
    const nowMs = Date.now();
    setTickNow(nowMs);
    const nextRounds = metconLog.roundsCompleted + 1;
    const isDone = nextRounds >= targetRounds;

    if (isDone) {
      playTimerFinishBeep();
    } else {
      playShortBeep(880, 0.1);
    }

    onUpdate(prev => {
      const prevGuards = resolveMetconExecutionGuards(prev, nowMs);
      if (!prevGuards.canCompleteForTimeRound) return prev;
      const target =
        typeof prev.targetRounds === 'number' && Number.isFinite(prev.targetRounds)
          ? prev.targetRounds
          : 3;
      const resolvedElapsed = prevGuards.elapsedSec;
      const updatedRounds = prev.roundsCompleted + 1;
      const done = updatedRounds >= target;
      const cap = getEffectiveMetconTimeCapSec(prev);
      const finishedBefore = done && (!cap || resolvedElapsed < cap);
      const next: MetconResultLog = {
        ...prev,
        roundsCompleted: updatedRounds,
        finishedBeforeCap: finishedBefore,
        elapsedTimeSec: resolvedElapsed,
        activeTimerStartedAt: done
          ? undefined
          : prev.activeTimerStartedAt
          ? nowMs
          : undefined
      };
      return done || prev.completionRecord
        ? {
            ...next,
            completionRecord: resolveMetconCompletionRecord(next, nowMs, {
              userConfirmedComplete: false
            })
          }
        : next;
    });
  };

  const adjustForTimeRounds = (delta: number) => {
    if (!guards.canEditStructure) return;
    const nowMs = Date.now();
    setTickNow(nowMs);
    onUpdate(prev => {
      const prevGuards = resolveMetconExecutionGuards(prev, nowMs);
      if (!prevGuards.canEditStructure) return prev;
      const baseTarget =
        typeof prev.targetRounds === 'number' && Number.isFinite(prev.targetRounds)
          ? prev.targetRounds
          : 3;
      const newRounds = Math.max(1, baseTarget + delta);
      const next: MetconResultLog = {
        ...prev,
        targetRounds: newRounds,
        finishedBeforeCap:
          prev.roundsCompleted >= newRounds && Boolean(prev.finishedBeforeCap)
      };
      if (!prev.completionRecord) return next;
      const nextRecord = resolveMetconCompletionRecord(next, nowMs, {
        userConfirmedComplete: false
      });
      return {
        ...next,
        completionRecord:
          nextRecord.timerOutcome === 'running' || nextRecord.timerOutcome === 'not_started'
            ? undefined
            : nextRecord
      };
    });
  };

  const canInterruptTimer = guards.canInterrupt;
  const canConfirmManualCompletion = guards.canConfirmManualCompletion;

  const updateWorkWithCompletionSync = (
    patchFn: (prev: MetconResultLog) => MetconResultLog
  ) => {
    if (!guards.canScoreWork) return;
    const nowMs = Date.now();
    setTickNow(nowMs);
    onUpdate(prev => {
      const prevGuards = resolveMetconExecutionGuards(prev, nowMs);
      if (!prevGuards.canScoreWork) return prev;
      const next = patchFn(prev);
      const countersChanged =
        next.roundsCompleted !== prev.roundsCompleted ||
        next.partialReps !== prev.partialReps;
      const currentOutcome = resolveMetconCompletionRecord(
        next,
        nowMs,
        countersChanged ? { userConfirmedComplete: false } : undefined
      );
      if (
        prev.completionRecord ||
        currentOutcome.timerOutcome === 'protocol_finished' ||
        currentOutcome.timerOutcome === 'time_cap_reached'
      ) {
        return {
          ...next,
          completionRecord: currentOutcome
        };
      }
      return next;
    });
  };

  return (
    <div
      data-execution-phase={guards.phase}
      data-timer-outcome={completionRecord.timerOutcome}
      data-completion-state={completionRecord.completionState}
      data-evidence-kind={completionRecord.evidenceKind}
      className="bg-gradient-to-b from-orange-950/40 via-zinc-900 to-zinc-900 border border-orange-500/40 rounded-3xl p-4 shadow-xl"
    >
      {/* Header bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3 pb-2.5 border-b border-orange-500/20">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <div className="p-2 rounded-xl bg-orange-500/20 text-orange-400 shrink-0">
            <Flame className="w-5 h-5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[10px] font-black uppercase tracking-wider text-orange-300 bg-orange-500/20 px-2 py-0.5 rounded-md border border-orange-500/30">
                {metconLog.type.replace('_', ' ').toUpperCase()}
              </span>
              <span className="text-[10px] text-zinc-400">
                {metconLog.type === 'emom'
                  ? emomTiming
                    ? isAllMovementsEmom
                      ? `${totalEmomIntervals} intervalli · Tutti i movimenti (${formatEmomDurationLabel(totalEmomDurationSec)})`
                      : `${totalEmomIntervals} intervalli (${effectiveEmomRounds} rotazioni × ${exerciseCount} es. · ${formatEmomDurationLabel(totalEmomDurationSec)})`
                    : 'Configurazione EMOM non valida'
                  : metconLog.type === 'tabata'
                  ? tabataTiming
                    ? `${tabataTiming.totalRounds} round · 20s/10s (${formatEmomDurationLabel(tabataTiming.totalDurationSec)})`
                    : 'Configurazione Tabata non valida'
                  : metconLog.type === 'free'
                  ? 'Senza limite di tempo'
                  : metconLog.type === 'for_time'
                  ? effectiveCapSec
                    ? `Cap ${formatEmomDurationLabel(effectiveCapSec)}`
                    : 'Nessun Time Cap'
                  : metconLog.type === 'rounds_cap'
                  ? `Finestra ${formatEmomDurationLabel(roundsCapSec)}`
                  : metconLog.type === 'interval'
                  ? intervalPlan
                    ? `${intervalPlan.durationSummary.totalWorkStations} stazioni · ${
                        intervalPlan.durationSummary.durationEvaluability === 'evaluable' &&
                        intervalPlan.durationSummary.prescribedDurationSec !== null
                          ? `Durata ${formatEmomDurationLabel(intervalPlan.durationSummary.prescribedDurationSec)}`
                          : intervalPlan.durationSummary.durationEvaluability === 'partially_evaluable'
                          ? `Parziale (${formatEmomDurationLabel(intervalPlan.durationSummary.deterministicKnownDurationSec)} noti)`
                          : 'A prescrizione'
                      }`
                    : 'Configurazione Interval non valida'
                  : effectiveCapSec
                  ? `Cap ${formatEmomDurationLabel(effectiveCapSec)}`
                  : ''}
              </span>
            </div>
            <h3 className="text-sm font-bold text-white mt-0.5 truncate">
              {metconLog.title}
            </h3>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onOpenCustomizer}
            className="min-h-[44px] px-3 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-xs font-semibold text-orange-300 flex items-center gap-1.5 border border-orange-500/30"
            title="Personalizza o crea metcon al momento"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
            <span>Modifica</span>
          </button>

          <button
            type="button"
            onClick={resetTimer}
            className="min-w-[44px] min-h-[44px] flex items-center justify-center text-zinc-500 hover:text-white rounded-xl hover:bg-zinc-800"
            title="Azzera timer"
            aria-label="Azzera timer Metcon"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
        </div>
      </div>

      {confirmReset && (
        <div className="mb-3 p-2.5 rounded-2xl bg-amber-500/15 border border-amber-500/40 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
            <span className="text-[11px] font-semibold text-amber-200">
              Azzerare il Metcon e i dati registrati?
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setConfirmReset(false)}
              className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-[11px] font-semibold text-zinc-300"
            >
              Annulla
            </button>
            <button
              type="button"
              onClick={executeReset}
              className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-red-500 hover:bg-red-400 text-[11px] font-bold text-white"
            >
              Conferma azzeramento
            </button>
          </div>
        </div>
      )}

      {canInterruptTimer && (
        <div
          data-testid="metcon-paused-interrupt-bar"
          className="mb-3 px-3 py-2 rounded-2xl bg-zinc-950/80 border border-zinc-700/80 flex flex-wrap items-center justify-between gap-2"
        >
          <span className="text-[11px] font-medium text-zinc-300">
            Timer in pausa — riprendi oppure registra l&apos;interruzione
          </span>
          <button
            type="button"
            onClick={handleInterruptMetcon}
            className="min-h-[36px] px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-600/80 text-[11px] font-bold text-amber-200"
          >
            Interrompi
          </button>
        </div>
      )}

      {completionRecord.timerOutcome === 'interrupted' && (
        <div
          data-testid="metcon-interrupted-banner"
          className="mb-3 p-2.5 rounded-2xl bg-amber-500/15 border border-amber-500/40 flex flex-wrap items-center justify-between gap-2"
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
            <div className="min-w-0">
              <span className="text-xs font-bold text-amber-200 block">
                Timer interrotto
              </span>
              <span className="text-[10px] text-amber-100/80 block">
                {completionRecord.evidenceKind === 'user_confirmed'
                  ? 'Completamento confermato manualmente'
                  : completionRecord.completionState === 'partial'
                  ? 'Lavoro parziale rispetto al target'
                  : completionRecord.completionState === 'completed'
                  ? 'Target oggettivo raggiunto'
                  : 'Da verificare — nessuna conferma automatica'}
              </span>
            </div>
          </div>
          {canConfirmManualCompletion && (
            <button
              type="button"
              onClick={handleConfirmManualCompletion}
              className="min-h-[36px] px-3 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-[11px] font-bold text-zinc-950 shrink-0"
            >
              Conferma completamento
            </button>
          )}
        </div>
      )}

      {/* ======================================================== */}
      {/* 1. AMRAP: TIMER COUNTDOWN + CONTAGIRI COMPLETO E PARZIALE */}
      {/* ======================================================== */}
      {metconLog.type === 'amrap' && (
        <div className="space-y-3">
          {/* Main Countdown Display */}
          <div className="bg-zinc-950/80 rounded-2xl p-3 border border-orange-500/30 flex flex-wrap items-center justify-between gap-3">
            <div>
              <span className="text-[10px] uppercase font-bold text-orange-400 tracking-wider block">
                Tempo Rimanente (Countdown)
              </span>
              <div className="text-3xl font-black font-mono text-white tracking-tight">
                {formatMinSec(amrapRemainingSec)}
              </div>
              <span className="text-[10px] text-zinc-400">
                Trascorso: {formatMinSec(elapsedSec)} / {formatMinSec(amrapCapSec)}
              </span>
            </div>

            <button
              type="button"
              onClick={toggleTimer}
              disabled={!guards.canToggleTimer}
              className={`min-h-[44px] px-4 py-2.5 rounded-2xl font-bold text-xs flex items-center gap-1.5 transition-all shadow-lg disabled:opacity-40 disabled:cursor-not-allowed shrink-0 ${
                isRunning
                  ? 'bg-amber-500 hover:bg-amber-400 text-zinc-950 shadow-amber-500/20'
                  : 'bg-orange-500 hover:bg-orange-400 text-zinc-950 shadow-orange-500/20'
              }`}
            >
              {isRunning ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current" />}
              {isRunning ? 'Pausa' : 'Avvia AMRAP'}
            </button>
          </div>

          {isAmrapDone && completionRecord.timerOutcome !== 'interrupted' && (
            completionRecord.completionState === 'completed' &&
            completionRecord.evidenceKind === 'objective_complete' ? (
              <div className="p-2.5 bg-emerald-500/15 border border-emerald-500/30 rounded-xl text-center">
                <span className="text-xs font-bold text-emerald-300 flex items-center justify-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  AMRAP completato! ({metconLog.roundsCompleted} giri
                  {metconLog.partialReps > 0 ? ` + ${metconLog.partialReps} reps` : ''})
                </span>
              </div>
            ) : completionRecord.evidenceKind === 'user_confirmed' ? (
              <div className="p-2.5 bg-sky-500/15 border border-sky-500/35 rounded-xl text-center">
                <span className="text-xs font-bold text-sky-200 flex items-center justify-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-sky-300" />
                  AMRAP confermato manualmente ({metconLog.roundsCompleted} giri
                  {metconLog.partialReps > 0 ? ` + ${metconLog.partialReps} reps` : ''})
                </span>
              </div>
            ) : (
              <div className="p-2.5 bg-amber-500/15 border border-amber-500/35 rounded-xl text-center space-y-2">
                <span className="text-xs font-bold text-amber-200 flex items-center justify-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 text-amber-400" />
                  Finestra AMRAP terminata — nessun lavoro registrato
                </span>
                <span className="text-[10px] text-amber-100/80 block">
                  Da verificare: registra giri/reps o conferma manualmente se completato.
                </span>
                {canConfirmManualCompletion && (
                  <button
                    type="button"
                    onClick={handleConfirmManualCompletion}
                    className="min-h-[36px] px-3 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-[11px] font-bold text-zinc-950"
                  >
                    Conferma completamento
                  </button>
                )}
              </div>
            )
          )}

          {/* Quick Time Cap Selector */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
            <span className="text-[10px] text-zinc-500 font-bold uppercase shrink-0">Durata:</span>
            {[5, 8, 10, 12, 15, 20].map(m => (
              <button
                key={m}
                type="button"
                onClick={() => setAmrapCapMinutes(m)}
                disabled={!guards.canEditStructure}
                className={`px-2.5 py-1 rounded-lg text-xs font-mono font-bold transition-all disabled:opacity-40 disabled:cursor-not-allowed ${
                  amrapCapSec === m * 60
                    ? 'bg-orange-500 text-zinc-950 shadow-sm'
                    : 'bg-zinc-800/80 text-zinc-400 hover:text-white border border-zinc-700/60'
                }`}
              >
                {m}'
              </button>
            ))}
          </div>

          {/* AMRAP Contagiri Speciale */}
          <div className="bg-zinc-900/90 rounded-2xl p-3 border border-zinc-800">
            <div className="text-xs font-bold text-zinc-300 uppercase tracking-wide mb-2 flex items-center justify-between">
              <span>Contagiri AMRAP</span>
              <span className="text-orange-400 text-xs font-mono font-black">
                {metconLog.roundsCompleted} Giri {metconLog.partialReps > 0 ? `+ ${metconLog.partialReps} reps` : ''}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {/* Big +1 Round button */}
              <button
                type="button"
                disabled={!guards.canScoreWork}
                onClick={() => {
                  if (!guards.canScoreWork) return;
                  playShortBeep(880, 0.08);
                  updateWorkWithCompletionSync(prev => ({
                    ...prev,
                    roundsCompleted: prev.roundsCompleted + 1
                  }));
                }}
                className="min-h-[44px] py-3 bg-gradient-to-r from-orange-500 to-amber-500 hover:from-orange-400 hover:to-amber-400 active:scale-98 text-zinc-950 font-black rounded-xl text-xs flex items-center justify-center gap-1.5 shadow-md shadow-orange-500/20 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <Plus className="w-4 h-4 stroke-[3]" />
                +1 Giro Completo
              </button>

              {/* -1 Round button */}
              <button
                type="button"
                disabled={!guards.canScoreWork}
                onClick={() =>
                  updateWorkWithCompletionSync(prev => ({
                    ...prev,
                    roundsCompleted: Math.max(0, prev.roundsCompleted - 1)
                  }))
                }
                className="min-h-[44px] py-3 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 font-semibold rounded-xl text-xs flex items-center justify-center gap-1 border border-zinc-700 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <Minus className="w-3.5 h-3.5" />
                Correggi Giro (-1)
              </button>
            </div>

            {/* Partial reps counter */}
            <div className="mt-2.5 pt-2 border-t border-zinc-800 flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] text-zinc-400">
                Ripetizioni parziali ultimo giro:
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={!guards.canScoreWork}
                  onClick={() =>
                    updateWorkWithCompletionSync(prev => ({
                      ...prev,
                      partialReps: Math.max(0, prev.partialReps - 1)
                    }))
                  }
                  aria-label="Diminuisci ripetizioni parziali"
                  className="min-w-[44px] min-h-[44px] rounded-lg bg-zinc-800 hover:bg-zinc-700 text-white font-bold flex items-center justify-center text-sm disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  -
                </button>
                <span className="font-mono font-bold text-white min-w-[28px] text-center text-xs">
                  {metconLog.partialReps}
                </span>
                <button
                  type="button"
                  disabled={!guards.canScoreWork}
                  onClick={() =>
                    updateWorkWithCompletionSync(prev => ({
                      ...prev,
                      partialReps: prev.partialReps + 1
                    }))
                  }
                  aria-label="Aumenta ripetizioni parziali"
                  className="min-w-[44px] min-h-[44px] rounded-lg bg-zinc-800 hover:bg-zinc-700 text-white font-bold flex items-center justify-center text-sm disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  +
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* 2. FOR TIME: CRONOMETRO ASCENDENTE + TARGET GIRI (+ CAP OPZ.) */}
      {/* ======================================================== */}
      {metconLog.type === 'for_time' && (
        <div className="space-y-3">
          {/* Main Stopwatch Display */}
          <div className="bg-zinc-950/80 rounded-2xl p-3 border border-orange-500/30 flex flex-wrap items-center justify-between gap-3">
            <div>
              <span className="text-[10px] uppercase font-bold text-orange-400 tracking-wider block">
                Cronometro For Time
              </span>
              <div className="text-3xl font-black font-mono text-white tracking-tight">
                {formatMinSec(elapsedSec)}
              </div>
              <span className="text-[10px] text-zinc-400">
                {effectiveCapSec ? `Time Cap: ${formatMinSec(effectiveCapSec)}` : 'Senza Time Cap'}
              </span>
            </div>

            <button
              type="button"
              onClick={toggleTimer}
              disabled={!guards.canToggleTimer}
              className={`min-h-[44px] px-4 py-2.5 rounded-2xl font-bold text-xs flex items-center gap-1.5 transition-all shadow-lg disabled:opacity-40 disabled:cursor-not-allowed shrink-0 ${
                isRunning
                  ? 'bg-amber-500 hover:bg-amber-400 text-zinc-950 shadow-amber-500/20'
                  : 'bg-orange-500 hover:bg-orange-400 text-zinc-950 shadow-orange-500/20'
              }`}
            >
              {isRunning ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current" />}
              {isRunning ? 'Pausa' : 'Avvia Cronometro'}
            </button>
          </div>

          {/* For Time Contagiri Speciale */}
          <div className="bg-zinc-900/90 rounded-2xl p-3 border border-zinc-800">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-bold text-zinc-300 uppercase tracking-wide">
                  Contagiri For Time
                </span>
                <span className="text-[10px] text-zinc-500">
                  (Target: {targetRounds} giri)
                </span>
              </div>

              {/* Adjust target rounds */}
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={!guards.canEditStructure}
                  onClick={() => adjustForTimeRounds(-1)}
                  className="min-w-[36px] min-h-[36px] rounded-lg bg-zinc-800 text-zinc-400 hover:text-white flex items-center justify-center text-xs font-bold disabled:opacity-40 disabled:cursor-not-allowed"
                  title="Diminuisci giri"
                  aria-label="Diminuisci giri target For Time"
                >
                  -
                </button>
                <span className="font-mono text-xs font-bold text-orange-400 px-1">
                  {targetRounds} giri
                </span>
                <button
                  type="button"
                  disabled={!guards.canEditStructure}
                  onClick={() => adjustForTimeRounds(1)}
                  className="min-w-[36px] min-h-[36px] rounded-lg bg-zinc-800 text-zinc-400 hover:text-white flex items-center justify-center text-xs font-bold disabled:opacity-40 disabled:cursor-not-allowed"
                  title="Aumenta giri"
                  aria-label="Aumenta giri target For Time"
                >
                  +
                </button>
              </div>
            </div>

            {/* Rounds dots preview */}
            <div className="grid grid-cols-4 sm:grid-cols-6 gap-1.5 mb-3">
              {Array.from({ length: targetRounds }, (_, i) => {
                const isPassed = i < metconLog.roundsCompleted;
                const isCurrent = i === metconLog.roundsCompleted;
                return (
                  <div
                    key={i}
                    className={`py-1 rounded-lg text-center font-mono text-[11px] font-bold border transition-all ${
                      isPassed
                        ? 'bg-emerald-500 text-zinc-950 border-emerald-400 font-black'
                        : isCurrent
                        ? 'bg-orange-500/20 text-orange-300 border-orange-500 animate-pulse'
                        : 'bg-zinc-800 text-zinc-500 border-zinc-700/50'
                    }`}
                  >
                    G{i + 1}
                  </div>
                );
              })}
            </div>

            {/* Round Action Button / Result Banner */}
            {isForTimeDone ? (
              <div className="p-2.5 bg-emerald-500/15 border border-emerald-500/30 rounded-xl text-center space-y-1">
                <span className="text-xs font-bold text-emerald-300 flex items-center justify-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  Circuito Completato in {formatMinSec(elapsedSec)}!
                </span>
                <span className="text-[10px] text-zinc-400 block font-mono">
                  {targetRounds} giri terminati con successo
                </span>
              </div>
            ) : isForTimeCapReached ? (
              <div className="p-2.5 bg-amber-500/15 border border-amber-500/35 rounded-xl text-center space-y-1">
                <span className="text-xs font-bold text-amber-200 flex items-center justify-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 text-amber-400" />
                  Time Cap raggiunto ({formatMinSec(effectiveCapSec!)})
                </span>
                <span className="text-[10px] text-zinc-400 block font-mono">
                  {metconLog.roundsCompleted} di {targetRounds} giri completati entro il limite
                </span>
              </div>
            ) : (
              <button
                type="button"
                disabled={!guards.canCompleteForTimeRound}
                onClick={handleForTimeRoundComplete}
                title={
                  !guards.canCompleteForTimeRound
                    ? guards.phase === 'interrupted'
                      ? 'Timer interrotto: impossibile registrare altri giri'
                      : 'Avvia il cronometro prima di completare un giro'
                    : undefined
                }
                className="w-full py-3 bg-gradient-to-r from-emerald-500 to-emerald-600 hover:from-emerald-400 hover:to-emerald-500 active:scale-98 text-zinc-950 font-black rounded-xl text-xs uppercase tracking-wider flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/20 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <Check className="w-4 h-4 stroke-[3]" />
                {metconLog.roundsCompleted + 1 === targetRounds
                  ? `🏁 Completa Ultimo Giro e Ferma Tempo`
                  : `Completa Giro ${metconLog.roundsCompleted + 1} di ${targetRounds}`}
              </button>
            )}
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* 2B. ROUNDS CAP: FINESTRA A TEMPO (COUNTDOWN) + MAX GIRI   */}
      {/* ======================================================== */}
      {metconLog.type === 'rounds_cap' && (
        <div className="space-y-3">
          {/* Main Countdown Window Display */}
          <div className="bg-zinc-950/80 rounded-2xl p-3 border border-orange-500/30 flex flex-wrap items-center justify-between gap-3">
            <div>
              <span className="text-[10px] uppercase font-bold text-orange-400 tracking-wider block">
                Finestra a Tempo (Rounds Cap)
              </span>
              <div className="text-3xl font-black font-mono text-white tracking-tight">
                {formatMinSec(roundsCapRemainingSec)}
              </div>
              <span className="text-[10px] text-zinc-400">
                Trascorso: {formatMinSec(elapsedSec)} / {formatMinSec(roundsCapSec)}
              </span>
            </div>

            <button
              type="button"
              onClick={toggleTimer}
              disabled={!guards.canToggleTimer}
              className={`min-h-[44px] px-4 py-2.5 rounded-2xl font-bold text-xs flex items-center gap-1.5 transition-all shadow-lg disabled:opacity-40 disabled:cursor-not-allowed shrink-0 ${
                isRunning
                  ? 'bg-amber-500 hover:bg-amber-400 text-zinc-950 shadow-amber-500/20'
                  : 'bg-orange-500 hover:bg-orange-400 text-zinc-950 shadow-orange-500/20'
              }`}
            >
              {isRunning ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current" />}
              {isRunning ? 'Pausa' : 'Avvia Rounds Cap'}
            </button>
          </div>

          {isRoundsCapDone && completionRecord.timerOutcome !== 'interrupted' && (
            completionRecord.completionState === 'completed' &&
            completionRecord.evidenceKind === 'objective_complete' ? (
              <div className="p-2.5 bg-emerald-500/15 border border-emerald-500/30 rounded-xl text-center">
                <span className="text-xs font-bold text-emerald-300 flex items-center justify-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  Finestra Rounds Cap terminata! ({metconLog.roundsCompleted} giri completati
                  {metconLog.partialReps > 0 ? ` + ${metconLog.partialReps} reps` : ''})
                </span>
              </div>
            ) : completionRecord.completionState === 'partial' &&
              completionRecord.evidenceKind === 'objective_incomplete' ? (
              <div className="p-2.5 bg-amber-500/15 border border-amber-500/35 rounded-xl text-center space-y-1">
                <span className="text-xs font-bold text-amber-200 flex items-center justify-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 text-amber-400" />
                  Time Cap raggiunto ({formatMinSec(roundsCapSec)})
                </span>
                <span className="text-[10px] text-zinc-400 block font-mono">
                  {metconLog.roundsCompleted} di {metconLog.targetRounds} giri completati
                  {metconLog.partialReps > 0 ? ` + ${metconLog.partialReps} reps` : ''}
                </span>
              </div>
            ) : completionRecord.evidenceKind === 'user_confirmed' ? (
              <div className="p-2.5 bg-sky-500/15 border border-sky-500/35 rounded-xl text-center">
                <span className="text-xs font-bold text-sky-200 flex items-center justify-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-sky-300" />
                  Rounds Cap confermato manualmente ({metconLog.roundsCompleted} giri completati
                  {metconLog.partialReps > 0 ? ` + ${metconLog.partialReps} reps` : ''})
                </span>
              </div>
            ) : (
              <div className="p-2.5 bg-amber-500/15 border border-amber-500/35 rounded-xl text-center space-y-2">
                <span className="text-xs font-bold text-amber-200 flex items-center justify-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 text-amber-400" />
                  {metconLog.roundsCompleted > 0 || metconLog.partialReps > 0
                    ? `Finestra Rounds Cap terminata — target non definito (${metconLog.roundsCompleted} giri${metconLog.partialReps > 0 ? ` + ${metconLog.partialReps} reps` : ''})`
                    : 'Finestra Rounds Cap terminata — nessun lavoro registrato'}
                </span>
                <span className="text-[10px] text-amber-100/80 block">
                  {metconLog.roundsCompleted > 0 || metconLog.partialReps > 0
                    ? 'Da verificare: nessun target di riferimento per certificare il completamento.'
                    : 'Da verificare: registra giri/reps o conferma manualmente se completato.'}
                </span>
                {canConfirmManualCompletion && (
                  <button
                    type="button"
                    onClick={handleConfirmManualCompletion}
                    className="min-h-[36px] px-3 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-[11px] font-bold text-zinc-950"
                  >
                    Conferma completamento
                  </button>
                )}
              </div>
            )
          )}

          <div className="bg-zinc-900/90 rounded-2xl p-3 border border-zinc-800">
            <div className="text-xs font-bold text-zinc-300 uppercase tracking-wide mb-2 flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-1.5">
                <span>Contagiri Rounds Cap</span>
                {metconLog.targetRounds && metconLog.targetRounds > 0 && (
                  <span className="text-[10px] font-normal text-zinc-400">
                    (Rif.: {metconLog.targetRounds} giri)
                  </span>
                )}
              </div>
              <span className="text-orange-400 text-xs font-mono font-black">
                {metconLog.roundsCompleted} Giri {metconLog.partialReps > 0 ? `+ ${metconLog.partialReps} reps` : ''}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={!guards.canScoreWork}
                onClick={() => {
                  if (!guards.canScoreWork) return;
                  playShortBeep(880, 0.08);
                  updateWorkWithCompletionSync(prev => ({
                    ...prev,
                    roundsCompleted: prev.roundsCompleted + 1,
                    finishedBeforeCap: false
                  }));
                }}
                className="min-h-[44px] py-3 bg-gradient-to-r from-orange-500 to-amber-500 hover:from-orange-400 hover:to-amber-400 active:scale-98 text-zinc-950 font-black rounded-xl text-xs flex items-center justify-center gap-1.5 shadow-md shadow-orange-500/20 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <Plus className="w-4 h-4 stroke-[3]" />
                +1 Giro Completo
              </button>

              <button
                type="button"
                disabled={!guards.canScoreWork}
                onClick={() =>
                  updateWorkWithCompletionSync(prev => ({
                    ...prev,
                    roundsCompleted: Math.max(0, prev.roundsCompleted - 1),
                    finishedBeforeCap: false
                  }))
                }
                className="min-h-[44px] py-3 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 font-semibold rounded-xl text-xs flex items-center justify-center gap-1 border border-zinc-700 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <Minus className="w-3.5 h-3.5" />
                Correggi Giro (-1)
              </button>
            </div>

            <div className="mt-2.5 pt-2 border-t border-zinc-800 flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] text-zinc-400">
                Ripetizioni parziali ultimo giro:
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={!guards.canScoreWork}
                  onClick={() =>
                    updateWorkWithCompletionSync(prev => ({
                      ...prev,
                      partialReps: Math.max(0, prev.partialReps - 1)
                    }))
                  }
                  aria-label="Diminuisci ripetizioni parziali"
                  className="min-w-[44px] min-h-[44px] rounded-lg bg-zinc-800 hover:bg-zinc-700 text-white font-bold flex items-center justify-center text-sm disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  -
                </button>
                <span className="font-mono font-bold text-white min-w-[28px] text-center text-xs">
                  {metconLog.partialReps}
                </span>
                <button
                  type="button"
                  disabled={!guards.canScoreWork}
                  onClick={() =>
                    updateWorkWithCompletionSync(prev => ({
                      ...prev,
                      partialReps: prev.partialReps + 1
                    }))
                  }
                  aria-label="Aumenta ripetizioni parziali"
                  className="min-w-[44px] min-h-[44px] rounded-lg bg-zinc-800 hover:bg-zinc-700 text-white font-bold flex items-center justify-center text-sm disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  +
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* 3. EMOM: CONTA IL MINUTO O FRAZIONI PER NUMERO DI GIRI MULTIPLO DEGLI ESERCIZI */}
      {/* ======================================================== */}
      {metconLog.type === 'emom' && emomTimingError && (
        <div
          role="alert"
          data-testid="emom-invalid-config-banner"
          className="bg-amber-950/35 border border-amber-500/40 rounded-2xl p-3.5 space-y-2.5"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <div className="space-y-1 min-w-0">
              <div className="text-xs font-bold text-amber-200">
                Configurazione EMOM non valida
              </div>
              <p className="text-[11px] text-amber-100/80 leading-snug">
                {emomTimingError}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onOpenCustomizer}
              className="min-h-[44px] px-3 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-bold flex items-center gap-1.5"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              Correggi configurazione
            </button>
            {isRunning && (
              <button
                type="button"
                onClick={toggleTimer}
                className="min-h-[44px] px-3 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-semibold"
              >
                Ferma timer
              </button>
            )}
          </div>
        </div>
      )}

      {metconLog.type === 'emom' && emomTiming && (
        <div className="space-y-3">
          {/* EMOM Interval Fraction Selector */}
          <div className="flex items-center justify-between bg-zinc-950/70 p-2 rounded-2xl border border-zinc-800 flex-wrap gap-2">
            <span className="text-[10px] font-bold uppercase text-zinc-400 tracking-wider">
              Frazione EMOM:
            </span>
            <div className="flex flex-wrap items-center gap-1">
              {[
                { label: '30s', val: 30 },
                { label: '45s', val: 45 },
                { label: '1 Min (60s)', val: 60 },
                { label: '90s', val: 90 },
                { label: '2 Min', val: 120 }
              ].map(opt => (
                <button
                  key={opt.val}
                  type="button"
                  disabled={!guards.canEditStructure}
                  onClick={() => setEmomIntervalFraction(opt.val)}
                  className={`min-h-[36px] px-2.5 py-1 rounded-lg text-[11px] font-mono font-bold transition-all disabled:opacity-40 disabled:cursor-not-allowed ${
                    intervalSec === opt.val
                      ? 'bg-orange-500 text-zinc-950 shadow-sm'
                      : 'bg-zinc-800 text-zinc-400 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Adjust Target Rounds / Intervals */}
          <div className="flex flex-wrap items-center justify-between bg-zinc-950/70 px-3 py-1.5 rounded-2xl border border-zinc-800 gap-2">
            <div className="text-[11px] text-zinc-300 min-w-0">
              {isAllMovementsEmom ? (
                <>
                  <span className="font-bold text-orange-400">{totalEmomIntervals} Intervalli Totali</span> · Tutti i{' '}
                  {movements.length} movimenti ({formatEmomDurationLabel(totalEmomDurationSec)})
                </>
              ) : (
                <>
                  <span className="font-bold text-orange-400">{exerciseCount} Esercizi</span> × {effectiveEmomRounds}{' '}
                  Rotazioni = <span className="font-bold text-white">{totalEmomIntervals} Intervalli Totali</span> (
                  {formatEmomDurationLabel(totalEmomDurationSec)})
                </>
              )}
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <span className="text-[10px] text-zinc-500 uppercase font-bold">
                {isAllMovementsEmom ? 'Intervalli:' : 'Rotazioni:'}
              </span>
              <button
                type="button"
                disabled={!guards.canEditStructure}
                onClick={() => adjustEmomRounds(-1)}
                aria-label="Diminuisci rotazioni EMOM"
                className="min-w-[36px] min-h-[36px] rounded-lg bg-zinc-800 text-zinc-300 hover:text-white flex items-center justify-center text-xs font-bold disabled:opacity-40 disabled:cursor-not-allowed"
              >
                -
              </button>
              <span className="font-mono text-xs font-black text-white px-1">
                {effectiveEmomRounds}
              </span>
              <button
                type="button"
                disabled={!guards.canEditStructure}
                onClick={() => adjustEmomRounds(1)}
                aria-label="Aumenta rotazioni EMOM"
                className="min-w-[36px] min-h-[36px] rounded-lg bg-zinc-800 text-zinc-300 hover:text-white flex items-center justify-center text-xs font-bold disabled:opacity-40 disabled:cursor-not-allowed"
              >
                +
              </button>
            </div>
          </div>

          {/* Main EMOM Clock Display */}
          <div className="bg-zinc-950/90 rounded-2xl p-3.5 border border-orange-500/40 shadow-inner">
            <div className="flex items-center justify-between mb-2">
              <div>
                <span className="text-[10px] uppercase font-bold text-orange-400 tracking-wider block">
                  Intervallo Corrente (EMOM {intervalSec}s · {isAllMovementsEmom ? 'All Movements' : 'Alternating Station'})
                </span>
                <div className="text-2xl font-black font-mono text-white">
                  Intervallo {currentEmomInterval} di {totalEmomIntervals}
                </div>
                <span className="text-[10px] text-zinc-400">
                  {isAllMovementsEmom
                    ? `Tutti i ${movements.length} movimenti in questo intervallo`
                    : `Rotazione ${currentEmomRound} di ${effectiveEmomRounds} • Es. ${currentEmomExerciseIdx + 1} di ${exerciseCount}`}
                </span>
              </div>

              {/* Second countdown of the current minute / fraction */}
              <div className="text-right">
                <span className="text-[10px] uppercase font-bold text-zinc-400 block">
                  Fine Intervallo
                </span>
                <div className={`text-3xl font-black font-mono ${secondsLeftInCurrentInterval <= 5 ? 'text-red-400 animate-pulse' : 'text-orange-300'}`}>
                  {secondsLeftInCurrentInterval}s
                </div>
              </div>
            </div>

            {/* Progress bar of current interval fraction */}
            <div className="w-full bg-zinc-800 rounded-full h-2 overflow-hidden mb-3">
              <div
                className="bg-gradient-to-r from-orange-500 to-amber-400 h-full transition-all duration-300"
                style={{ width: `${emomProgressPercent}%` }}
              />
            </div>

            {/* Active exercise banner for this specific interval */}
            {isAllMovementsEmom ? (
              <div className="p-3 bg-gradient-to-r from-orange-500/20 to-zinc-900 border border-orange-500/40 rounded-xl mb-2.5 space-y-1.5">
                <div className="text-[10px] font-black uppercase tracking-wider text-orange-400 flex items-center justify-between">
                  <span>👉 TUTTI I MOVIMENTI (INTERVALLO {currentEmomInterval}/{totalEmomIntervals})</span>
                  <span className="font-mono text-white font-bold">{secondsLeftInCurrentInterval}s rimasti</span>
                </div>
                <div className="space-y-1">
                  {movements.map((mov, idx) => (
                    <div key={idx} className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-bold text-white truncate">
                        {idx + 1}. {mov.name}
                      </span>
                      <span className="text-orange-200 font-semibold font-mono shrink-0">
                        {formatMetconMovementMeta(mov, { separator: ' • ' })}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <>
                {activeEmomMovement && (
                  <div className="p-3 bg-gradient-to-r from-orange-500/20 to-zinc-900 border border-orange-500/40 rounded-xl mb-2.5">
                    <div className="text-[10px] font-black uppercase tracking-wider text-orange-400 mb-1 flex items-center justify-between">
                      <span>👉 ESERCIZIO ATTIVO (INTERVALLO {currentEmomInterval}/{totalEmomIntervals})</span>
                      <span className="font-mono text-white font-bold">{secondsLeftInCurrentInterval}s rimasti</span>
                    </div>
                    <div className="text-sm font-black text-white">
                      {activeEmomMovement.name}
                    </div>
                    <div className="text-xs text-orange-200 font-semibold font-mono mt-0.5">
                      {formatMetconMovementMeta(activeEmomMovement, { separator: ' • ' })}
                    </div>
                  </div>
                )}

                {/* Next incoming exercise preview */}
                {currentEmomInterval < totalEmomIntervals && nextEmomMovement && (
                  <div className="text-[11px] text-zinc-400 px-1 py-1 bg-zinc-900/60 rounded-lg flex items-center justify-between mb-3 border border-zinc-800">
                    <span className="text-zinc-500">Prossimo (Intervallo {currentEmomInterval + 1}):</span>
                    <span className="font-semibold text-zinc-300 truncate max-w-[200px]">
                      {nextEmomMovement.name}
                    </span>
                  </div>
                )}
              </>
            )}

            {/* Finished state banner */}
            {isEmomFinished && completionRecord.timerOutcome !== 'interrupted' && (
              completionRecord.evidenceKind === 'user_confirmed' ? (
                <div className="p-2.5 bg-sky-500/20 border border-sky-500/40 rounded-xl text-center mb-3">
                  <span className="text-xs font-bold text-sky-200 flex items-center justify-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-sky-300" />
                    EMOM confermato manualmente ({totalEmomIntervals} intervalli trascorsi)
                  </span>
                </div>
              ) : (
                <div className="p-2.5 bg-amber-500/15 border border-amber-500/35 rounded-xl text-center mb-3 space-y-2">
                  <span className="text-xs font-bold text-amber-200 flex items-center justify-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 text-amber-400" />
                    Timer EMOM terminato — {totalEmomIntervals} intervalli trascorsi
                  </span>
                  <span className="text-[10px] text-amber-100/80 block">
                    Da verificare: conferma manualmente se hai completato gli intervalli.
                  </span>
                  {canConfirmManualCompletion && (
                    <button
                      type="button"
                      onClick={handleConfirmManualCompletion}
                      className="min-h-[36px] px-3 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-[11px] font-bold text-zinc-950"
                    >
                      Conferma completamento
                    </button>
                  )}
                </div>
              )
            )}

            {/* EMOM Controls: Play/Pause and FastForward */}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={toggleTimer}
                disabled={!guards.canToggleTimer}
                className={`flex-1 min-h-[44px] py-2.5 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 transition-all shadow-md disabled:opacity-40 disabled:cursor-not-allowed ${
                  isRunning
                    ? 'bg-amber-500 hover:bg-amber-400 text-zinc-950 shadow-amber-500/20'
                    : 'bg-orange-500 hover:bg-orange-400 text-zinc-950 shadow-orange-500/20'
                }`}
              >
                {isRunning ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current" />}
                {isRunning ? 'Pausa EMOM' : 'Avvia Timer EMOM'}
              </button>

              <button
                type="button"
                onClick={handleSkipToNextEmomInterval}
                disabled={!guards.canSkipEmomInterval}
                className="min-w-[44px] min-h-[44px] px-3 py-2.5 bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 disabled:cursor-not-allowed text-zinc-300 rounded-xl text-xs font-bold flex items-center justify-center gap-1 border border-zinc-700"
                title={
                  !guards.canSkipEmomInterval && guards.phase === 'not_started'
                    ? 'Avvia il timer EMOM prima di saltare un intervallo'
                    : 'Salta subito al prossimo intervallo'
                }
                aria-label="Salta al prossimo intervallo EMOM"
              >
                <FastForward className="w-4 h-4 text-orange-400" />
                <span className="hidden sm:inline">Prossimo</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* 4. TABATA (20s LAVORO / 10s RECUPERO) */}
      {/* ======================================================== */}
      {metconLog.type === 'tabata' && tabataTimingError && (
        <div
          role="alert"
          data-testid="tabata-invalid-config-banner"
          className="bg-amber-950/35 border border-amber-500/40 rounded-2xl p-3.5 space-y-2.5"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <div className="space-y-1 min-w-0">
              <div className="text-xs font-bold text-amber-200">
                Configurazione Tabata non valida
              </div>
              <p className="text-[11px] text-amber-100/80 leading-snug">
                {tabataTimingError}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onOpenCustomizer}
              className="min-h-[44px] px-3 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-bold flex items-center gap-1.5"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              Correggi configurazione
            </button>
            {isRunning && (
              <button
                type="button"
                onClick={toggleTimer}
                className="min-h-[44px] px-3 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-semibold"
              >
                Ferma timer
              </button>
            )}
          </div>
        </div>
      )}

      {metconLog.type === 'tabata' && tabataSnapshot && (
        <div className="space-y-3">
          <div
            className={`rounded-2xl p-3.5 border transition-colors ${
              tabataSnapshot.isCompleted
                ? 'bg-emerald-950/30 border-emerald-500/40'
                : tabataSnapshot.phase === 'work'
                ? 'bg-orange-950/35 border-orange-500/50'
                : 'bg-cyan-950/35 border-cyan-500/50'
            }`}
          >
            <div className="flex items-center justify-between gap-2 mb-2.5">
              <div>
                <span
                  className={`inline-block text-[10px] uppercase font-black tracking-wider px-2 py-0.5 rounded-md border mb-1 ${
                    tabataSnapshot.isCompleted
                      ? completionRecord.evidenceKind === 'user_confirmed'
                        ? 'bg-sky-500/20 text-sky-200 border-sky-500/40'
                        : 'bg-amber-500/20 text-amber-200 border-amber-500/40'
                      : tabataSnapshot.phase === 'work'
                      ? 'bg-orange-500/20 text-orange-300 border-orange-500/40'
                      : 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40'
                  }`}
                >
                  {tabataSnapshot.isCompleted
                    ? completionRecord.evidenceKind === 'user_confirmed'
                      ? 'Tabata Confermato'
                      : 'Timer Terminato'
                    : tabataSnapshot.phase === 'work'
                    ? 'Fase Lavoro · 20s'
                    : 'Fase Recupero · 10s'}
                </span>
                <div className="text-lg font-black font-mono text-white">
                  Round {tabataSnapshot.currentRound} di {tabataSnapshot.totalRounds}
                </div>
                <span className="text-[10px] text-zinc-400 font-mono">
                  Trascorso: {formatMinSec(elapsedSec)} / {formatMinSec(tabataSnapshot.totalDurationSec)}
                  {tabataSnapshot.isPartialFinalRound ? ' · ultimo round parziale' : ''}
                </span>
              </div>

              <div className="text-right shrink-0">
                <span className="text-[10px] uppercase font-bold text-zinc-400 block">
                  {tabataSnapshot.isCompleted ? 'Fine' : 'Restante Fase'}
                </span>
                <div
                  data-testid="tabata-phase-remaining"
                  className={`text-3xl font-black font-mono ${
                    tabataSnapshot.isCompleted
                      ? 'text-emerald-300'
                      : tabataSnapshot.phase === 'work'
                      ? 'text-orange-300'
                      : 'text-cyan-300'
                  }`}
                >
                  {tabataSnapshot.phaseRemainingSec}s
                </div>
              </div>
            </div>

            <div className="w-full bg-zinc-800 rounded-full h-2 overflow-hidden mb-3">
              <div
                className={`h-full transition-all duration-300 ${
                  tabataSnapshot.isCompleted
                    ? 'bg-emerald-400'
                    : tabataSnapshot.phase === 'work'
                    ? 'bg-gradient-to-r from-orange-500 to-amber-400'
                    : 'bg-gradient-to-r from-cyan-500 to-sky-400'
                }`}
                style={{ width: `${tabataSnapshot.phaseProgressPct}%` }}
              />
            </div>

            <button
              type="button"
              onClick={toggleTimer}
              disabled={!guards.canToggleTimer}
              className={`w-full min-h-[44px] py-2.5 px-4 rounded-2xl font-bold text-xs flex items-center justify-center gap-1.5 transition-all shadow-lg disabled:opacity-40 disabled:cursor-not-allowed ${
                isRunning
                  ? 'bg-amber-500 hover:bg-amber-400 text-zinc-950'
                  : 'bg-orange-500 hover:bg-orange-400 text-zinc-950'
              }`}
            >
              {isRunning ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current" />}
              {isRunning ? 'Pausa' : 'Avvia'}
            </button>
          </div>

          {tabataSnapshot.isCompleted && completionRecord.timerOutcome !== 'interrupted' && (
            completionRecord.evidenceKind === 'user_confirmed' ? (
              <div className="p-2.5 bg-sky-500/20 border border-sky-500/40 rounded-xl text-center">
                <span className="text-xs font-bold text-sky-200 flex items-center justify-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-sky-300" />
                  Tabata confermato manualmente
                </span>
              </div>
            ) : (
              <div className="p-2.5 bg-amber-500/15 border border-amber-500/35 rounded-xl text-center space-y-2">
                <span className="text-xs font-bold text-amber-200 flex items-center justify-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 text-amber-400" />
                  Timer Tabata terminato
                </span>
                <span className="text-[10px] text-amber-100/80 block">
                  Da verificare: conferma manualmente se hai completato tutti i round.
                </span>
                {canConfirmManualCompletion && (
                  <button
                    type="button"
                    onClick={handleConfirmManualCompletion}
                    className="min-h-[36px] px-3 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-[11px] font-bold text-zinc-950"
                  >
                    Conferma completamento
                  </button>
                )}
              </div>
            )
          )}
        </div>
      )}

      {/* ======================================================== */}
      {/* 5. INTERVAL (PROTOCOLLO GENERICO A SEQUENZA)            */}
      {/* ======================================================== */}
      {metconLog.type === 'interval' && intervalPlanError && (
        <div
          role="alert"
          data-testid="interval-invalid-config-banner"
          className="bg-amber-950/35 border border-amber-500/40 rounded-2xl p-3.5 space-y-2"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <div className="space-y-1 min-w-0">
              <div className="text-xs font-bold text-amber-200">
                Configurazione Interval non valida
              </div>
              <p className="text-[11px] text-amber-100/80 leading-snug">{intervalPlanError}</p>
            </div>
          </div>
        </div>
      )}

      {metconLog.type === 'interval' && intervalPlan && liveIntervalState && (
        <div className="space-y-3" data-testid="interval-protocol-panel">
          <div
            data-testid="interval-phase-card"
            data-interval-phase={liveIntervalState.phase}
            className={`rounded-2xl p-3.5 border transition-colors ${
              liveIntervalState.phase === 'completed'
                ? intervalCounts.allCompleted
                  ? 'bg-emerald-950/30 border-emerald-500/40'
                  : 'bg-amber-950/30 border-amber-500/40'
                : liveIntervalState.phase === 'rest'
                ? 'bg-cyan-950/35 border-cyan-500/50'
                : liveIntervalState.phase === 'awaiting_prescription'
                ? 'bg-amber-950/35 border-amber-500/50'
                : 'bg-orange-950/35 border-orange-500/50'
            }`}
          >
            <div className="flex items-start justify-between gap-2 mb-2.5">
              <div className="min-w-0 flex-1">
                <span
                  className={`inline-block text-[10px] uppercase font-black tracking-wider px-2 py-0.5 rounded-md border mb-1 ${
                    liveIntervalState.phase === 'completed'
                      ? intervalCounts.allCompleted
                        ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                        : 'bg-amber-500/20 text-amber-200 border-amber-500/40'
                      : liveIntervalState.phase === 'rest'
                      ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40'
                      : liveIntervalState.phase === 'awaiting_prescription'
                      ? 'bg-amber-500/20 text-amber-200 border-amber-500/40'
                      : 'bg-orange-500/20 text-orange-300 border-orange-500/40'
                  }`}
                >
                  {liveIntervalState.phase === 'completed'
                    ? intervalCounts.allCompleted
                      ? 'Completato'
                      : 'Sequenza Terminata (Parziale)'
                    : liveIntervalState.phase === 'rest'
                    ? 'Recupero'
                    : liveIntervalState.phase === 'awaiting_prescription'
                    ? 'In Attesa Conferma'
                    : 'Lavoro'}
                </span>

                <div className="text-sm font-bold text-white truncate">
                  {currentIntervalStep
                    ? currentIntervalStep.kind === 'rest'
                      ? currentIntervalStep.nextLabel
                        ? `Recupero prima di ${currentIntervalStep.nextLabel}`
                        : 'Recupero finale'
                      : currentIntervalStep.label ||
                        getStationDisplayLabel(
                          metconLog.intervalSequence!.stations.find(
                            s => s.id === currentIntervalStep.stationId
                          ) ?? metconLog.intervalSequence!.stations[0]
                        )
                    : `${intervalCounts.completedCount}/${intervalCounts.totalCount} stazioni completate`}
                </div>

                <div className="text-[11px] text-zinc-400 font-mono mt-0.5">
                  {metconLog.intervalSequence?.repeatMode === 'full_sequence'
                    ? `Round ${liveIntervalState.currentRound}/${metconLog.intervalSequence.rounds}`
                    : currentIntervalStep && currentIntervalStep.kind !== 'rest'
                    ? `Stazione ${liveIntervalState.currentStationOrder + 1} · Rip. ${currentIntervalStep.stationRepetition}/${currentIntervalStep.totalStationRepetitions}`
                    : `Stazioni ${intervalCounts.completedCount}/${intervalCounts.totalCount}`}
                  {nextIntervalStation
                    ? ` · Prossima: ${nextIntervalStation.label || nextIntervalStation.stationId}`
                    : ''}
                </div>
              </div>

              <div className="text-right shrink-0">
                <span className="text-[10px] uppercase font-bold text-zinc-400 block">
                  {liveIntervalState.phase === 'awaiting_prescription'
                    ? 'Prescrizione'
                    : liveIntervalState.phase === 'completed'
                    ? 'Trascorso'
                    : 'Restante'}
                </span>
                <div
                  data-testid="interval-phase-remaining"
                  className={`text-2xl font-black font-mono ${
                    liveIntervalState.phase === 'completed'
                      ? 'text-emerald-300'
                      : liveIntervalState.phase === 'rest'
                      ? 'text-cyan-300'
                      : liveIntervalState.phase === 'awaiting_prescription'
                      ? 'text-amber-300'
                      : 'text-orange-300'
                  }`}
                >
                  {liveIntervalState.phase === 'awaiting_prescription'
                    ? 'Manuale'
                    : liveIntervalState.phase === 'completed'
                    ? formatMinSec(elapsedSec)
                    : `${liveIntervalState.phaseRemainingSec ?? 0}s`}
                </div>
              </div>
            </div>

            {currentIntervalStep && currentIntervalStep.kind !== 'rest' && (
              <div className="mb-3 px-2.5 py-2 rounded-xl bg-zinc-950/70 border border-zinc-800 space-y-1">
                {currentIntervalStep.movements.map((mv, mIdx) => (
                  <div
                    key={mIdx}
                    className="flex items-center justify-between text-xs gap-2"
                  >
                    <span className="text-zinc-200 font-medium truncate">{mv.name}</span>
                    <span className="font-mono text-orange-300 text-[11px] shrink-0">
                      {formatMetconMovementMeta(mv)}
                    </span>
                  </div>
                ))}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              {(liveIntervalState.phase === 'work' || liveIntervalState.phase === 'rest') && (
                <button
                  type="button"
                  onClick={toggleTimer}
                  disabled={!guards.canToggleTimer}
                  className={`flex-1 min-h-[44px] py-2.5 px-4 rounded-2xl font-bold text-xs flex items-center justify-center gap-1.5 transition-all shadow-lg disabled:opacity-40 disabled:cursor-not-allowed ${
                    isRunning
                      ? 'bg-amber-500 hover:bg-amber-400 text-zinc-950'
                      : 'bg-orange-500 hover:bg-orange-400 text-zinc-950'
                  }`}
                >
                  {isRunning ? (
                    <Pause className="w-4 h-4 fill-current" />
                  ) : (
                    <Play className="w-4 h-4 fill-current" />
                  )}
                  {isRunning
                    ? 'Pausa'
                    : liveIntervalState.phaseDurationSec !== null &&
                      liveIntervalState.phaseRemainingSec !== null &&
                      liveIntervalState.phaseRemainingSec < liveIntervalState.phaseDurationSec
                    ? 'Riprendi'
                    : 'Avvia'}
                </button>
              )}

              {liveIntervalState.phase === 'awaiting_prescription' && (
                <button
                  type="button"
                  disabled={!guards.canConfirmIntervalStation}
                  onClick={handleConfirmIntervalStation}
                  className="flex-1 min-h-[44px] py-2.5 px-4 rounded-2xl font-bold text-xs flex items-center justify-center gap-1.5 bg-emerald-500 hover:bg-emerald-400 text-zinc-950 shadow-lg disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <Check className="w-4 h-4" />
                  Conferma stazione
                </button>
              )}

              {liveIntervalState.phase !== 'completed' && (
                <button
                  type="button"
                  disabled={!guards.canSkipIntervalStep}
                  onClick={handleSkipIntervalStep}
                  className="min-w-[44px] min-h-[44px] px-3 py-2.5 bg-zinc-800 hover:bg-zinc-700 text-zinc-200 rounded-2xl text-xs font-bold flex items-center justify-center gap-1.5 border border-zinc-700 disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <FastForward className="w-4 h-4 text-orange-400" />
                  <span>
                    {liveIntervalState.phase === 'rest' ? 'Salta pausa' : 'Salta stazione'}
                  </span>
                </button>
              )}
            </div>
          </div>

          {/* Station completion checklist */}
          <div
            data-testid="interval-station-list"
            className="bg-zinc-950/80 rounded-2xl p-3 border border-zinc-800 space-y-1.5"
          >
            <div className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider mb-1 flex items-center justify-between">
              <span>Stazioni pianificate ({intervalCounts.totalCount})</span>
              <span className="font-mono text-orange-300">
                {intervalCounts.completedCount}/{intervalCounts.totalCount} completate
                {intervalCounts.skippedCount > 0
                  ? ` · ${intervalCounts.skippedCount} saltate`
                  : ''}
              </span>
            </div>
            {liveIntervalState.stationResults.map((slot, sIdx) => {
              const matchedStation = metconLog.intervalSequence?.stations.find(
                st => st.id === slot.stationId
              );
              const stationTitle = matchedStation
                ? getStationDisplayLabel(matchedStation)
                : slot.stationId;
              const isCurrent =
                currentIntervalStep !== null &&
                currentIntervalStep.kind !== 'rest' &&
                currentIntervalStep.stationResultIndex === sIdx;
              return (
                <div
                  key={`${slot.stepIndex}_${slot.stationId}`}
                  data-station-status={slot.status}
                  className={`flex items-center justify-between gap-2 text-xs py-1.5 px-2 rounded-lg border ${
                    isCurrent
                      ? 'border-orange-500/40 bg-orange-950/25'
                      : 'border-zinc-800/70 bg-zinc-900/40'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <span className="text-zinc-200 font-medium truncate block">
                      {sIdx + 1}. {stationTitle}
                    </span>
                    <span className="text-[10px] text-zinc-500 font-mono">
                      {metconLog.intervalSequence?.repeatMode === 'full_sequence'
                        ? `Round ${slot.roundNumber}`
                        : `Rip. ${slot.stationRepetition}/${slot.totalStationRepetitions}`}
                      {' · '}
                      {slot.completionTrigger === 'duration' ? 'Durata' : 'Prescrizione'}
                    </span>
                  </div>
                  <span
                    className={`text-[10px] font-bold px-2 py-0.5 rounded-md border shrink-0 ${
                      slot.status === 'completed_by_timer'
                        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                        : slot.status === 'confirmed_manual'
                        ? 'bg-sky-500/15 text-sky-300 border-sky-500/30'
                        : slot.status === 'skipped'
                        ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                        : 'bg-zinc-800 text-zinc-400 border-zinc-700'
                    }`}
                  >
                    {slot.status === 'completed_by_timer'
                      ? 'Completata'
                      : slot.status === 'confirmed_manual'
                      ? 'Confermata'
                      : slot.status === 'skipped'
                      ? 'Saltata'
                      : 'In attesa'}
                  </span>
                </div>
              );
            })}
          </div>

          {completionRecord.completionState === 'completed' &&
            completionRecord.evidenceKind === 'objective_complete' && (
              <div
                data-testid="interval-complete-banner"
                className="p-2.5 bg-emerald-500/20 border border-emerald-500/40 rounded-xl text-center"
              >
                <span className="text-xs font-bold text-emerald-200 flex items-center justify-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-300" />
                  Circuito Interval completato ({intervalCounts.completedCount}/{intervalCounts.totalCount} stazioni)
                </span>
              </div>
            )}

          {completionRecord.completionState === 'partial' &&
            completionRecord.timerOutcome !== 'interrupted' && (
              <div
                data-testid="interval-partial-banner"
                className="p-2.5 bg-amber-500/15 border border-amber-500/40 rounded-xl text-center space-y-1"
              >
                <span className="text-xs font-bold text-amber-200 flex items-center justify-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 text-amber-400" />
                  Completamento parziale ({intervalCounts.completedCount}/{intervalCounts.totalCount} stazioni)
                </span>
                <span className="text-[10px] text-amber-100/80 block">
                  {intervalCounts.skippedCount > 0
                    ? `${intervalCounts.skippedCount} saltate`
                    : ''}
                  {intervalCounts.skippedCount > 0 && intervalCounts.pendingCount > 0 ? ' · ' : ''}
                  {intervalCounts.pendingCount > 0
                    ? `${intervalCounts.pendingCount} in attesa`
                    : ''}
                </span>
              </div>
            )}
        </div>
      )}

      {/* ======================================================== */}
      {/* 6. FREE TIMER */}
      {/* ======================================================== */}
      {metconLog.type === 'free' && (
        <div className="space-y-3">
          <div className="bg-zinc-950/80 rounded-2xl p-3 border border-orange-500/30 flex flex-wrap items-center justify-between gap-3">
            <div>
              <span className="text-[10px] uppercase font-bold text-orange-400 tracking-wider block">
                Timer Circuito Libero
              </span>
              <div className="text-3xl font-black font-mono text-white tracking-tight">
                {formatMinSec(elapsedSec)}
              </div>
              <span className="text-[10px] text-zinc-400">
                Nessun time cap o completamento automatico
              </span>
            </div>

            <button
              type="button"
              onClick={toggleTimer}
              disabled={!guards.canToggleTimer}
              className={`min-h-[44px] px-4 py-2.5 rounded-2xl font-bold text-xs flex items-center gap-1.5 transition-all shadow-lg disabled:opacity-40 disabled:cursor-not-allowed shrink-0 ${
                isRunning
                  ? 'bg-amber-500 hover:bg-amber-400 text-zinc-950'
                  : 'bg-orange-500 hover:bg-orange-400 text-zinc-950'
              }`}
            >
              {isRunning ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current" />}
              {isRunning ? 'Pausa' : 'Avvia'}
            </button>
          </div>
        </div>
      )}

      {/* Movements list overview with loads */}
      <div className="mt-3 bg-zinc-950/80 rounded-2xl p-3 border border-zinc-800 space-y-1.5">
        <div className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider mb-1 flex items-center justify-between">
          <span>Sequenza Movimenti ({movements.length})</span>
          <span className="text-orange-400 font-mono text-[10px]">
            {metconLog.type === 'emom'
              ? emomTiming
                ? isAllMovementsEmom
                  ? `${effectiveEmomRounds} intervalli · Tutti i movimenti`
                  : `Rotazione ${effectiveEmomRounds} giri`
                : 'Configurazione non valida'
              : metconLog.type === 'tabata'
              ? tabataTiming
                ? `${tabataTiming.totalRounds} round · 20s/10s`
                : 'Configurazione non valida'
              : metconLog.type === 'interval'
              ? intervalPlan
                ? `${intervalCounts.totalCount} stazioni · ${
                    metconLog.intervalSequence?.repeatMode === 'full_sequence'
                      ? `${metconLog.intervalSequence.rounds} round`
                      : 'Per stazione'
                  }`
                : 'Configurazione non valida'
              : metconLog.type === 'for_time'
              ? `${targetRounds} giri target`
              : metconLog.type === 'rounds_cap'
              ? metconLog.targetRounds && metconLog.targetRounds > 0
                ? `Rif. ${metconLog.targetRounds} giri`
                : 'Max giri nella finestra'
              : metconLog.type === 'amrap'
              ? 'Max giri nel tempo'
              : 'Circuito libero'}
          </span>
        </div>
        {movements.map((mov, mi) => (
          <div key={mi} className="flex items-center justify-between text-xs py-1 border-b border-zinc-800/60 last:border-b-0">
            <span className="text-zinc-200 font-medium truncate pr-2">
              {mi + 1}. {mov.name}
            </span>
            <span className="font-mono text-orange-300 text-[11px] shrink-0 font-semibold">
              {formatMetconMovementMeta(mov)}
            </span>
          </div>
        ))}
      </div>

      {/* Template instructions (read-only guidance, separate from athlete sensations) */}
      {metconLog.instructions && (
        <div className="mt-3 px-3 py-2 bg-zinc-950/70 border border-zinc-800 rounded-xl text-[11px] text-zinc-400 leading-snug">
          <span className="font-semibold text-zinc-300">Note circuito: </span>
          {metconLog.instructions}
        </div>
      )}

      {/* Sensations input */}
      <div className="mt-3">
        <label className="block text-[11px] font-semibold text-zinc-400 mb-1">
          Sensazioni & Note Metcon (carichi usati, RPE, ritmo, transizioni)
        </label>
        <input
          type="text"
          placeholder="Es. 4 giri unbroken con 30kg sui thruster, fiato ok..."
          value={metconLog.sensations || ''}
          onFocus={e => e.currentTarget.select()}
          onChange={e => onUpdate(prev => ({ ...prev, sensations: e.target.value }))}
          className="w-full bg-zinc-800 border border-zinc-700/80 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-orange-500"
        />
      </div>
    </div>
  );
};
