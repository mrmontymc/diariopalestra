import type { ActivityExecutionStatus, MetconResultLog } from '../types/workout';
import type {
  MetconCompletionRecord,
  MetconIntervalExecutionState,
  MetconTimerOutcome
} from '../types/metconDomain';
import {
  getEffectiveMetconTimeCapSec,
  hasMetconExecutionProgress,
  resolveMetconCompletionRecord,
  resolveMetconElapsedSec,
  resolveMetconExecutionStatus
} from './calorieCalculator';
import {
  advanceIntervalStateByTime,
  buildIntervalExecutionPlan,
  countCompletedIntervalStations,
  createInitialIntervalExecutionState,
  hasIntervalExecutionProgress
} from './intervalEngine';
import {
  resolveEmomTimingForRuntime,
  resolveTabataTimingForRuntime
} from './metconTiming';

/**
 * Canonical Phase 2 runtime execution phase derived from existing Metcon records.
 *
 * Mapping to existing domain types:
 * - `not_started`  <-> ActivityExecutionStatus `'planned'`, MetconTimerOutcome `'not_started'`
 * - `running`      <-> ActivityExecutionStatus `'started'`, MetconTimerOutcome `'running'`, activeTimerStartedAt defined
 * - `paused`       <-> ActivityExecutionStatus `'started'`, MetconTimerOutcome `'running'`, activeTimerStartedAt undefined
 * - `completed`    <-> Objective target/protocol complete OR manual confirmation (`completionState === 'completed'`)
 * - `expired`      <-> Time cap / duration / sequence reached without full completion (`partial` or `unverified`)
 * - `interrupted`  <-> Explicit interruption (`timerOutcome === 'interrupted'` and timer stopped)
 */
export type MetconExecutionPhase =
  | 'not_started'
  | 'running'
  | 'paused'
  | 'completed'
  | 'expired'
  | 'interrupted';

export interface MetconExecutionGuards {
  readonly phase: MetconExecutionPhase;
  readonly activityStatus: ActivityExecutionStatus;
  readonly timerOutcome: MetconTimerOutcome;
  readonly completionRecord: MetconCompletionRecord;
  readonly elapsedSec: number;
  readonly isConfigValid: boolean;

  readonly canStartOrResume: boolean;
  readonly canPause: boolean;
  readonly canToggleTimer: boolean;
  readonly canInterrupt: boolean;
  readonly canScoreWork: boolean;
  readonly canCompleteForTimeRound: boolean;
  readonly canSkipEmomInterval: boolean;
  readonly canConfirmIntervalStation: boolean;
  readonly canSkipIntervalStep: boolean;
  readonly canEditStructure: boolean;
  readonly canConfirmManualCompletion: boolean;
}

export interface EmomSkipResolution {
  readonly nextIntervalStartSec: number;
  readonly reachedEnd: boolean;
  readonly currentIntervalIdx: number;
}

function getEffectiveTargetRounds(metcon: MetconResultLog): number {
  return typeof metcon.targetRounds === 'number' && Number.isFinite(metcon.targetRounds)
    ? metcon.targetRounds
    : 3;
}

function resolveLiveIntervalState(
  metcon: MetconResultLog,
  nowMs: number
): { isValid: boolean; state: MetconIntervalExecutionState | null } {
  if (metcon.type !== 'interval') {
    return { isValid: true, state: null };
  }
  if (!metcon.intervalSequence) {
    return { isValid: false, state: null };
  }
  const planRes = buildIntervalExecutionPlan(metcon.intervalSequence);
  if (!planRes.ok) {
    return { isValid: false, state: null };
  }
  const baseState = metcon.intervalState ?? createInitialIntervalExecutionState(planRes.value);
  const isRunning = Boolean(metcon.activeTimerStartedAt);
  const liveState =
    isRunning && (baseState.phase === 'work' || baseState.phase === 'rest')
      ? advanceIntervalStateByTime(
          planRes.value,
          baseState.phaseStartedAtMs
            ? baseState
            : { ...baseState, phaseStartedAtMs: metcon.activeTimerStartedAt },
          nowMs
        )
      : baseState;
  return { isValid: true, state: liveState };
}

/**
 * Pure, deterministic single source of truth for Metcon execution phase
 * and action permissions. Shared between UI disabled states and state-updating handlers.
 */
export function resolveMetconExecutionGuards(
  metcon: MetconResultLog,
  nowMs = Date.now()
): MetconExecutionGuards {
  const isRunning = Boolean(metcon.activeTimerStartedAt);
  const elapsedSec = resolveMetconElapsedSec(metcon, nowMs);
  const effectiveCapSec = getEffectiveMetconTimeCapSec(metcon);
  const completionRecord = resolveMetconCompletionRecord(metcon, nowMs);
  const activityStatus = resolveMetconExecutionStatus(metcon, nowMs);
  const timerOutcome = completionRecord.timerOutcome;

  const emomTimingRes = metcon.type === 'emom' ? resolveEmomTimingForRuntime(metcon) : null;
  const emomTiming = emomTimingRes?.ok ? emomTimingRes.value : null;

  const tabataTimingRes = metcon.type === 'tabata' ? resolveTabataTimingForRuntime(metcon) : null;
  const tabataTiming = tabataTimingRes?.ok ? tabataTimingRes.value : null;

  const intervalInfo = resolveLiveIntervalState(metcon, nowMs);
  const liveIntervalState = intervalInfo.state;

  const isConfigValid =
    metcon.type === 'emom'
      ? Boolean(emomTiming)
      : metcon.type === 'tabata'
      ? Boolean(tabataTiming)
      : metcon.type === 'interval'
      ? intervalInfo.isValid
      : true;

  const hasProgress = hasMetconExecutionProgress(metcon, nowMs);
  const hasStartedStatus = metcon.executionStatus === 'started';

  let phase: MetconExecutionPhase;

  if (timerOutcome === 'interrupted' && !isRunning) {
    phase = 'interrupted';
  } else if (metcon.type === 'interval') {
    if (liveIntervalState?.phase === 'completed') {
      const counts = countCompletedIntervalStations(liveIntervalState);
      phase = counts.allCompleted ? 'completed' : 'expired';
    } else if (isRunning) {
      phase = 'running';
    } else if (
      hasIntervalExecutionProgress(liveIntervalState ?? undefined) ||
      elapsedSec > 0 ||
      hasStartedStatus
    ) {
      phase = 'paused';
    } else {
      phase = 'not_started';
    }
  } else if (metcon.type === 'for_time') {
    const targetRounds = getEffectiveTargetRounds(metcon);
    const isForTimeDone =
      Boolean(metcon.finishedBeforeCap) || metcon.roundsCompleted >= targetRounds;
    const isForTimeCapReached =
      !isForTimeDone && Boolean(effectiveCapSec && elapsedSec >= effectiveCapSec);
    if (isForTimeDone) {
      phase = 'completed';
    } else if (isForTimeCapReached) {
      phase = 'expired';
    } else if (isRunning) {
      phase = 'running';
    } else if (hasProgress || hasStartedStatus) {
      phase = 'paused';
    } else {
      phase = 'not_started';
    }
  } else if (metcon.type === 'amrap' || metcon.type === 'rounds_cap') {
    const isWindowDone = Boolean(effectiveCapSec && elapsedSec >= effectiveCapSec);
    if (isWindowDone) {
      phase = completionRecord.completionState === 'completed' ? 'completed' : 'expired';
    } else if (isRunning) {
      phase = 'running';
    } else if (hasProgress || hasStartedStatus) {
      phase = 'paused';
    } else {
      phase = 'not_started';
    }
  } else if (metcon.type === 'emom') {
    const isEmomFinished = Boolean(emomTiming && elapsedSec >= emomTiming.totalDurationSec);
    if (isEmomFinished) {
      phase = completionRecord.completionState === 'completed' ? 'completed' : 'expired';
    } else if (isRunning) {
      phase = 'running';
    } else if (hasProgress || hasStartedStatus) {
      phase = 'paused';
    } else {
      phase = 'not_started';
    }
  } else if (metcon.type === 'tabata') {
    const isTabataFinished = Boolean(tabataTiming && elapsedSec >= tabataTiming.totalDurationSec);
    if (isTabataFinished) {
      phase = completionRecord.completionState === 'completed' ? 'completed' : 'expired';
    } else if (isRunning) {
      phase = 'running';
    } else if (hasProgress || hasStartedStatus) {
      phase = 'paused';
    } else {
      phase = 'not_started';
    }
  } else {
    // 'free'
    if (isRunning) {
      phase = 'running';
    } else if (hasProgress || hasStartedStatus) {
      phase = 'paused';
    } else {
      phase = 'not_started';
    }
  }

  const isActivePhase = phase === 'running' || phase === 'paused';

  const canPause =
    isRunning && phase !== 'completed' && phase !== 'expired' && phase !== 'interrupted';

  const canStartOrResume =
    isConfigValid &&
    (phase === 'not_started' || phase === 'paused') &&
    (metcon.type !== 'interval' ||
      liveIntervalState?.phase === 'work' ||
      liveIntervalState?.phase === 'rest');

  const canToggleTimer = isRunning ? canPause : canStartOrResume;

  const canInterrupt =
    !isRunning &&
    phase === 'paused' &&
    (elapsedSec > 0 ||
      (metcon.type === 'interval' &&
        hasIntervalExecutionProgress(liveIntervalState ?? undefined))) &&
    timerOutcome === 'running';

  const canScoreWork =
    (metcon.type === 'amrap' || metcon.type === 'rounds_cap') && isActivePhase;

  const canCompleteForTimeRound =
    metcon.type === 'for_time' && isActivePhase && elapsedSec > 0;

  const canSkipEmomInterval =
    metcon.type === 'emom' &&
    Boolean(emomTiming) &&
    isActivePhase &&
    elapsedSec < emomTiming!.totalDurationSec;

  const canConfirmIntervalStation =
    metcon.type === 'interval' &&
    isConfigValid &&
    phase !== 'completed' &&
    phase !== 'expired' &&
    phase !== 'interrupted' &&
    liveIntervalState?.phase === 'awaiting_prescription';

  const canSkipIntervalStep =
    metcon.type === 'interval' &&
    isConfigValid &&
    phase !== 'completed' &&
    phase !== 'expired' &&
    phase !== 'interrupted' &&
    liveIntervalState !== null &&
    liveIntervalState.phase !== 'completed' &&
    (phase !== 'not_started' || liveIntervalState.phase === 'awaiting_prescription');

  const canEditStructure = phase === 'not_started';

  const canConfirmManualCompletion =
    completionRecord.completionState === 'unverified' &&
    (timerOutcome === 'protocol_finished' ||
      timerOutcome === 'time_cap_reached' ||
      timerOutcome === 'interrupted');

  return {
    phase,
    activityStatus,
    timerOutcome,
    completionRecord,
    elapsedSec,
    isConfigValid,
    canStartOrResume,
    canPause,
    canToggleTimer,
    canInterrupt,
    canScoreWork,
    canCompleteForTimeRound,
    canSkipEmomInterval,
    canConfirmIntervalStation,
    canSkipIntervalStep,
    canEditStructure,
    canConfirmManualCompletion
  };
}

/**
 * Computes the next EMOM interval skip target deterministically from `prev`.
 * Returns `null` if preconditions fail or if a concurrent timer tick already moved
 * past `expectedIntervalIdx` (preventing double-advance races).
 */
export function resolveEmomSkipTransition(
  prev: MetconResultLog,
  nowMs: number,
  expectedIntervalIdx?: number
): EmomSkipResolution | null {
  const guards = resolveMetconExecutionGuards(prev, nowMs);
  if (!guards.canSkipEmomInterval) return null;

  const timingRes = resolveEmomTimingForRuntime(prev);
  if (!timingRes.ok) return null;

  const { intervalSec, totalDurationSec } = timingRes.value;
  if (guards.elapsedSec >= totalDurationSec) return null;

  const currentIntervalIdx = Math.floor(guards.elapsedSec / intervalSec);
  if (
    expectedIntervalIdx !== undefined &&
    currentIntervalIdx !== expectedIntervalIdx
  ) {
    return null;
  }

  const nextIntervalStartSec = Math.min(
    totalDurationSec,
    (currentIntervalIdx + 1) * intervalSec
  );
  const reachedEnd = nextIntervalStartSec >= totalDurationSec;

  return {
    nextIntervalStartSec,
    reachedEnd,
    currentIntervalIdx
  };
}
