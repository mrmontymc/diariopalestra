/**
 * Pure deterministic runtime engine for the generic INTERVAL protocol (M.4.3.4-R4).
 *
 * Strictly independent of React, DOM, storage, backup, and `metconGenerator.ts`.
 * Enforces approved decisions D1–D4:
 * - D1: `full_sequence` (sequence rounds) vs `per_station` (consecutive station reps with optional `station.rounds` override; no implicit inter-rep rest).
 * - D2: Rest matrix (`per_station + between_rounds` rejected; `per_station + after_each_station` rests once after all consecutive reps of the station).
 * - D3: `includeFinalRest` defaults (`none`: false, `after_each_station`: false, `after_sequence`: true, `between_rounds`: false; `none`/`between_rounds` never allow `true`).
 * - D4: Explicit per-station result tracking (`pending | completed_by_timer | confirmed_manual | skipped`); cursor position alone never proves completion.
 */

import type {
  MetconDurationEvaluability,
  MetconIntervalDurationSummary,
  MetconIntervalExecutionState,
  MetconIntervalSequenceSpec,
  MetconIntervalStationResult,
  MetconStation,
  MetconTimerOutcome,
} from '../types/metconDomain';
import type { MetconMovementItem } from '../types/workout';
import {
  resolveEffectiveIncludeFinalRest,
  validateIntervalSequence,
} from './metconDomainContracts';

export type IntervalRestReason =
  | 'after_each_station'
  | 'after_sequence'
  | 'between_rounds';

export interface IntervalWorkStep {
  readonly stepIndex: number;
  readonly kind: 'work';
  readonly stationId: string;
  readonly stationOrder: number;
  readonly label?: string;
  readonly movements: readonly MetconMovementItem[];
  readonly roundNumber: number;
  readonly totalRounds: number;
  readonly stationRepetition: number;
  readonly totalStationRepetitions: number;
  readonly durationSec: number;
  readonly stationResultIndex: number;
}

export interface IntervalPrescriptionStep {
  readonly stepIndex: number;
  readonly kind: 'awaiting_prescription';
  readonly stationId: string;
  readonly stationOrder: number;
  readonly label?: string;
  readonly movements: readonly MetconMovementItem[];
  readonly roundNumber: number;
  readonly totalRounds: number;
  readonly stationRepetition: number;
  readonly totalStationRepetitions: number;
  readonly stationResultIndex: number;
}

export interface IntervalRestStep {
  readonly stepIndex: number;
  readonly kind: 'rest';
  readonly durationSec: number;
  readonly restReason: IntervalRestReason;
  readonly isFinalRest: boolean;
  readonly roundNumber: number;
  readonly totalRounds: number;
  readonly stationId?: string;
  readonly stationOrder?: number;
  readonly nextLabel?: string;
}

export type IntervalTimelineStep =
  | IntervalWorkStep
  | IntervalPrescriptionStep
  | IntervalRestStep;

export interface IntervalExecutionPlan {
  readonly steps: readonly IntervalTimelineStep[];
  readonly stationSlots: readonly MetconIntervalStationResult[];
  readonly durationSummary: MetconIntervalDurationSummary;
  readonly effectiveIncludeFinalRest: boolean;
}

export type BuildIntervalPlanResult =
  | { readonly ok: true; readonly value: IntervalExecutionPlan }
  | { readonly ok: false; readonly error: string; readonly errors: readonly string[] };

export function getStationDisplayLabel(station: Pick<MetconStation, 'label' | 'order' | 'movements'>): string {
  if (typeof station.label === 'string' && station.label.trim().length > 0) {
    return station.label.trim();
  }
  const firstMovName = station.movements?.[0]?.name?.trim();
  if (firstMovName) {
    return firstMovName;
  }
  return `Stazione ${station.order + 1}`;
}

function cloneStationResults(
  results: readonly MetconIntervalStationResult[]
): MetconIntervalStationResult[] {
  return results.map(r => ({ ...r }));
}

function isValidStationId(station: MetconStation): station is MetconStation & { id: string } {
  return typeof station.id === 'string' && station.id.trim().length > 0;
}

/**
 * Expands a validated `MetconIntervalSequenceSpec` into a deterministic, ordered
 * execution timeline and deterministic duration summary (never inventing rep speeds).
 */
export function buildIntervalExecutionPlan(
  seq: MetconIntervalSequenceSpec
): BuildIntervalPlanResult {
  const errors = validateIntervalSequence(seq, { requireStationIds: true });
  if (errors.length > 0) {
    return {
      ok: false,
      error: errors[0],
      errors,
    };
  }

  const sortedStations = [...seq.stations].sort((a, b) => a.order - b.order);
  const effectiveIncludeFinalRest = resolveEffectiveIncludeFinalRest(seq);
  const steps: IntervalTimelineStep[] = [];
  const stationSlots: MetconIntervalStationResult[] = [];

  let timedStationsCount = 0;
  let prescriptionStationsCount = 0;
  let totalTimedWorkSec = 0;
  let totalPrescribedRestSec = 0;
  let finalRestSec = 0;

  const pushStationWorkStep = (
    station: MetconStation & { id: string },
    roundNumber: number,
    totalRounds: number,
    stationRepetition: number,
    totalStationRepetitions: number
  ) => {
    const stationResultIndex = stationSlots.length;
    const stepIndex = steps.length;
    const label = getStationDisplayLabel(station);

    stationSlots.push({
      stepIndex,
      stationId: station.id.trim(),
      stationOrder: station.order,
      roundNumber,
      stationRepetition,
      totalStationRepetitions,
      completionTrigger: station.completionTrigger,
      status: 'pending',
    });

    if (station.completionTrigger === 'duration') {
      timedStationsCount++;
      totalTimedWorkSec += station.workSec;
      steps.push({
        stepIndex,
        kind: 'work',
        stationId: station.id.trim(),
        stationOrder: station.order,
        label,
        movements: station.movements,
        roundNumber,
        totalRounds,
        stationRepetition,
        totalStationRepetitions,
        durationSec: station.workSec,
        stationResultIndex,
      });
    } else {
      prescriptionStationsCount++;
      steps.push({
        stepIndex,
        kind: 'awaiting_prescription',
        stationId: station.id.trim(),
        stationOrder: station.order,
        label,
        movements: station.movements,
        roundNumber,
        totalRounds,
        stationRepetition,
        totalStationRepetitions,
        stationResultIndex,
      });
    }
  };

  const pushRestStep = (params: {
    durationSec: number;
    restReason: IntervalRestReason;
    isFinalRest: boolean;
    roundNumber: number;
    totalRounds: number;
    stationId?: string;
    stationOrder?: number;
    nextLabel?: string;
  }) => {
    totalPrescribedRestSec += params.durationSec;
    if (params.isFinalRest) {
      finalRestSec += params.durationSec;
    }
    steps.push({
      stepIndex: steps.length,
      kind: 'rest',
      durationSec: params.durationSec,
      restReason: params.restReason,
      isFinalRest: params.isFinalRest,
      roundNumber: params.roundNumber,
      totalRounds: params.totalRounds,
      ...(params.stationId !== undefined ? { stationId: params.stationId } : {}),
      ...(params.stationOrder !== undefined ? { stationOrder: params.stationOrder } : {}),
      ...(params.nextLabel !== undefined ? { nextLabel: params.nextLabel } : {}),
    });
  };

  if (seq.repeatMode === 'full_sequence') {
    for (let r = 1; r <= seq.rounds; r++) {
      for (let i = 0; i < sortedStations.length; i++) {
        const station = sortedStations[i];
        if (!isValidStationId(station)) {
          return {
            ok: false,
            error: `stations[${i}].id mancante o non valido.`,
            errors: [`stations[${i}].id mancante o non valido.`],
          };
        }
        pushStationWorkStep(station, r, seq.rounds, 1, 1);

        const isLastStationInRound = i === sortedStations.length - 1;
        const isVeryLastStation = r === seq.rounds && isLastStationInRound;
        const stationRest = station.restAfterSec ?? 0;

        if (
          seq.restMode === 'after_each_station' &&
          stationRest > 0 &&
          (!isVeryLastStation || effectiveIncludeFinalRest)
        ) {
          const nextStation = isLastStationInRound
            ? r < seq.rounds
              ? sortedStations[0]
              : undefined
            : sortedStations[i + 1];
          pushRestStep({
            durationSec: stationRest,
            restReason: 'after_each_station',
            isFinalRest: isVeryLastStation,
            roundNumber: r,
            totalRounds: seq.rounds,
            stationId: station.id.trim(),
            stationOrder: station.order,
            nextLabel: nextStation ? getStationDisplayLabel(nextStation) : undefined,
          });
        }
      }

      const isLastRound = r === seq.rounds;
      if (
        seq.restMode === 'after_sequence' &&
        (seq.restAfterSequenceSec ?? 0) > 0 &&
        (!isLastRound || effectiveIncludeFinalRest)
      ) {
        pushRestStep({
          durationSec: seq.restAfterSequenceSec!,
          restReason: 'after_sequence',
          isFinalRest: isLastRound,
          roundNumber: r,
          totalRounds: seq.rounds,
          nextLabel: isLastRound ? undefined : getStationDisplayLabel(sortedStations[0]),
        });
      }

      if (
        seq.restMode === 'between_rounds' &&
        (seq.restBetweenRoundsSec ?? 0) > 0 &&
        !isLastRound
      ) {
        pushRestStep({
          durationSec: seq.restBetweenRoundsSec!,
          restReason: 'between_rounds',
          isFinalRest: false,
          roundNumber: r,
          totalRounds: seq.rounds,
          nextLabel: getStationDisplayLabel(sortedStations[0]),
        });
      }
    }
  } else {
    // D1: repeatMode === 'per_station'
    // All consecutive reps of a station finish before moving to the next station,
    // with NO implicit rest between reps of the same station.
    for (let i = 0; i < sortedStations.length; i++) {
      const station = sortedStations[i];
      if (!isValidStationId(station)) {
        return {
          ok: false,
          error: `stations[${i}].id mancante o non valido.`,
          errors: [`stations[${i}].id mancante o non valido.`],
        };
      }
      const totalStationReps = station.rounds ?? seq.rounds;
      for (let rep = 1; rep <= totalStationReps; rep++) {
        pushStationWorkStep(station, 1, 1, rep, totalStationReps);
      }

      // D2: per_station + after_each_station rests ONCE after all consecutive reps of the station.
      const isLastStation = i === sortedStations.length - 1;
      const stationRest = station.restAfterSec ?? 0;
      if (
        seq.restMode === 'after_each_station' &&
        stationRest > 0 &&
        (!isLastStation || effectiveIncludeFinalRest)
      ) {
        const nextStation = isLastStation ? undefined : sortedStations[i + 1];
        pushRestStep({
          durationSec: stationRest,
          restReason: 'after_each_station',
          isFinalRest: isLastStation,
          roundNumber: 1,
          totalRounds: 1,
          stationId: station.id.trim(),
          stationOrder: station.order,
          nextLabel: nextStation ? getStationDisplayLabel(nextStation) : undefined,
        });
      }
    }

    if (
      seq.restMode === 'after_sequence' &&
      (seq.restAfterSequenceSec ?? 0) > 0 &&
      effectiveIncludeFinalRest
    ) {
      pushRestStep({
        durationSec: seq.restAfterSequenceSec!,
        restReason: 'after_sequence',
        isFinalRest: true,
        roundNumber: 1,
        totalRounds: 1,
      });
    }
  }

  const totalWorkStations = timedStationsCount + prescriptionStationsCount;
  let durationEvaluability: MetconDurationEvaluability;
  if (totalWorkStations === 0 || timedStationsCount === 0) {
    durationEvaluability = 'not_evaluable';
  } else if (prescriptionStationsCount === 0) {
    durationEvaluability = 'evaluable';
  } else {
    durationEvaluability = 'partially_evaluable';
  }

  const deterministicKnownDurationSec = totalTimedWorkSec + totalPrescribedRestSec;
  const prescribedDurationSec =
    durationEvaluability === 'evaluable' ? deterministicKnownDurationSec : null;

  const durationSummary: MetconIntervalDurationSummary = Object.freeze({
    totalRounds: seq.repeatMode === 'full_sequence' ? seq.rounds : 1,
    totalWorkStations,
    timedStationsCount,
    prescriptionStationsCount,
    totalTimedWorkSec,
    totalPrescribedRestSec,
    includesFinalRest: finalRestSec > 0,
    finalRestSec,
    prescribedDurationSec,
    deterministicKnownDurationSec,
    estimatedDurationSec: prescribedDurationSec,
    durationEvaluability,
  });

  return {
    ok: true,
    value: Object.freeze({
      steps: Object.freeze(steps),
      stationSlots: Object.freeze(stationSlots),
      durationSummary,
      effectiveIncludeFinalRest,
    }),
  };
}

function buildStateForCursor(
  plan: IntervalExecutionPlan,
  cursorIndex: number,
  stationResults: readonly MetconIntervalStationResult[],
  options: {
    phaseRemainingSec?: number | null;
    phaseStartedAtMs?: number;
    totalRestSecExecuted?: number;
  } = {}
): MetconIntervalExecutionState {
  const safeRestTotal = Math.max(0, options.totalRestSecExecuted ?? 0);

  if (cursorIndex >= plan.steps.length) {
    const lastStep = plan.steps[plan.steps.length - 1];
    const lastStationSlot = plan.stationSlots[plan.stationSlots.length - 1];
    return {
      currentRound: lastStep ? lastStep.roundNumber : 1,
      currentStationId: lastStationSlot ? lastStationSlot.stationId : '',
      currentStationOrder: lastStationSlot ? lastStationSlot.stationOrder : 0,
      currentStationRepetition: lastStationSlot ? lastStationSlot.stationRepetition : 1,
      cursorIndex: plan.steps.length,
      phase: 'completed',
      phaseRemainingSec: 0,
      phaseDurationSec: 0,
      phaseStartedAtMs: undefined,
      stationResults: cloneStationResults(stationResults),
      totalRestSecExecuted: safeRestTotal,
    };
  }

  const step = plan.steps[Math.max(0, cursorIndex)];
  if (step.kind === 'work') {
    const phaseRemaining =
      options.phaseRemainingSec !== undefined && options.phaseRemainingSec !== null
        ? Math.max(0, Math.min(step.durationSec, Math.floor(options.phaseRemainingSec)))
        : step.durationSec;
    return {
      currentRound: step.roundNumber,
      currentStationId: step.stationId,
      currentStationOrder: step.stationOrder,
      currentStationRepetition: step.stationRepetition,
      cursorIndex: step.stepIndex,
      phase: 'work',
      phaseRemainingSec: phaseRemaining,
      phaseDurationSec: step.durationSec,
      phaseStartedAtMs: options.phaseStartedAtMs,
      stationResults: cloneStationResults(stationResults),
      totalRestSecExecuted: safeRestTotal,
    };
  }

  if (step.kind === 'awaiting_prescription') {
    return {
      currentRound: step.roundNumber,
      currentStationId: step.stationId,
      currentStationOrder: step.stationOrder,
      currentStationRepetition: step.stationRepetition,
      cursorIndex: step.stepIndex,
      phase: 'awaiting_prescription',
      phaseRemainingSec: null,
      phaseDurationSec: null,
      phaseStartedAtMs: undefined,
      stationResults: cloneStationResults(stationResults),
      totalRestSecExecuted: safeRestTotal,
    };
  }

  // rest step
  const phaseRemaining =
    options.phaseRemainingSec !== undefined && options.phaseRemainingSec !== null
      ? Math.max(0, Math.min(step.durationSec, Math.floor(options.phaseRemainingSec)))
      : step.durationSec;
  return {
    currentRound: step.roundNumber,
    currentStationId: step.stationId ?? plan.stationSlots[plan.stationSlots.length - 1]?.stationId ?? '',
    currentStationOrder: step.stationOrder ?? 0,
    currentStationRepetition: 1,
    cursorIndex: step.stepIndex,
    phase: 'rest',
    phaseRemainingSec: phaseRemaining,
    phaseDurationSec: step.durationSec,
    phaseStartedAtMs: options.phaseStartedAtMs,
    stationResults: cloneStationResults(stationResults),
    totalRestSecExecuted: safeRestTotal,
  };
}

export function createInitialIntervalExecutionState(
  plan: IntervalExecutionPlan
): MetconIntervalExecutionState {
  return buildStateForCursor(plan, 0, cloneStationResults(plan.stationSlots), {
    totalRestSecExecuted: 0,
  });
}

export function resetIntervalState(
  seq: MetconIntervalSequenceSpec
): MetconIntervalExecutionState | null {
  const planRes = buildIntervalExecutionPlan(seq);
  if (!planRes.ok) return null;
  return createInitialIntervalExecutionState(planRes.value);
}

export interface IntervalTimeAdvanceResult {
  readonly nextState: MetconIntervalExecutionState;
  readonly activeElapsedConsumedSec: number;
}

/**
 * Pure, idempotent, timestamp-driven state transition returning both the next state
 * and the exact active timed seconds consumed before stopping at `awaiting_prescription`
 * or `completed` (never including idle time after a stop boundary).
 */
export function advanceIntervalStateByTimeWithElapsed(
  plan: IntervalExecutionPlan,
  state: MetconIntervalExecutionState,
  nowMs: number
): IntervalTimeAdvanceResult {
  if (state.phase === 'completed' || state.phase === 'awaiting_prescription') {
    return { nextState: state, activeElapsedConsumedSec: 0 };
  }
  if (!state.phaseStartedAtMs || !Number.isFinite(state.phaseStartedAtMs)) {
    return { nextState: state, activeElapsedConsumedSec: 0 };
  }

  let cursorIndex = state.cursorIndex;
  const initialStep = plan.steps[cursorIndex];
  let remainingInPhase =
    state.phaseRemainingSec !== null && Number.isFinite(state.phaseRemainingSec)
      ? Math.max(0, state.phaseRemainingSec)
      : initialStep && (initialStep.kind === 'work' || initialStep.kind === 'rest')
        ? initialStep.durationSec
        : 0;
  let elapsedToConsume = Math.max(0, Math.floor((nowMs - state.phaseStartedAtMs) / 1000));
  let totalRestSecExecuted = Math.max(0, state.totalRestSecExecuted ?? 0);
  const nextResults = cloneStationResults(state.stationResults);
  let consumedAnyStep = false;
  let phaseAnchorMs = state.phaseStartedAtMs;
  let activeElapsedConsumedSec = 0;

  while (cursorIndex < plan.steps.length) {
    const step = plan.steps[cursorIndex];
    if (step.kind === 'awaiting_prescription') {
      return {
        nextState: buildStateForCursor(plan, cursorIndex, nextResults, {
          phaseRemainingSec: null,
          phaseStartedAtMs: undefined,
          totalRestSecExecuted,
        }),
        activeElapsedConsumedSec,
      };
    }

    if (elapsedToConsume < remainingInPhase) {
      const nextRemaining = Math.max(1, remainingInPhase - elapsedToConsume);
      if (!consumedAnyStep && elapsedToConsume === 0 && nextRemaining === state.phaseRemainingSec) {
        return { nextState: state, activeElapsedConsumedSec };
      }
      if (step.kind === 'rest' && elapsedToConsume > 0) {
        totalRestSecExecuted += elapsedToConsume;
      }
      activeElapsedConsumedSec += elapsedToConsume;
      return {
        nextState: buildStateForCursor(plan, cursorIndex, nextResults, {
          phaseRemainingSec: nextRemaining,
          phaseStartedAtMs: phaseAnchorMs + elapsedToConsume * 1000,
          totalRestSecExecuted,
        }),
        activeElapsedConsumedSec,
      };
    }

    // Current timed step completed!
    activeElapsedConsumedSec += remainingInPhase;
    elapsedToConsume -= remainingInPhase;
    phaseAnchorMs += remainingInPhase * 1000;
    consumedAnyStep = true;

    if (step.kind === 'work') {
      const existing = nextResults[step.stationResultIndex];
      if (existing && existing.status === 'pending') {
        nextResults[step.stationResultIndex] = {
          ...existing,
          status: 'completed_by_timer',
          actualWorkSec: step.durationSec,
          completedAtMs: phaseAnchorMs,
        };
      }
    } else if (step.kind === 'rest') {
      totalRestSecExecuted += remainingInPhase;
    }

    cursorIndex++;
    if (cursorIndex >= plan.steps.length) {
      return {
        nextState: buildStateForCursor(plan, cursorIndex, nextResults, {
          phaseRemainingSec: 0,
          phaseStartedAtMs: undefined,
          totalRestSecExecuted,
        }),
        activeElapsedConsumedSec,
      };
    }

    const nextStep = plan.steps[cursorIndex];
    if (nextStep.kind === 'awaiting_prescription') {
      return {
        nextState: buildStateForCursor(plan, cursorIndex, nextResults, {
          phaseRemainingSec: null,
          phaseStartedAtMs: undefined,
          totalRestSecExecuted,
        }),
        activeElapsedConsumedSec,
      };
    }

    remainingInPhase = nextStep.durationSec;
  }

  return {
    nextState: buildStateForCursor(plan, plan.steps.length, nextResults, {
      phaseRemainingSec: 0,
      phaseStartedAtMs: undefined,
      totalRestSecExecuted,
    }),
    activeElapsedConsumedSec,
  };
}

/**
 * Pure, idempotent, timestamp-driven state transition.
 * - Advances timed `work` and `rest` phases accurately across any elapsed gap (including app reload).
 * - Marks timed stations `completed_by_timer` ONLY when their full `durationSec` elapses.
 * - Stops IMMEDIATELY on `awaiting_prescription` (NEVER auto-completes prescription stations by time).
 * - Stops at `completed` without advancing past the end of the timeline.
 */
export function advanceIntervalStateByTime(
  plan: IntervalExecutionPlan,
  state: MetconIntervalExecutionState,
  nowMs: number
): MetconIntervalExecutionState {
  return advanceIntervalStateByTimeWithElapsed(plan, state, nowMs).nextState;
}

export function startOrResumeIntervalState(
  plan: IntervalExecutionPlan,
  state: MetconIntervalExecutionState,
  nowMs: number
): MetconIntervalExecutionState {
  if (state.phase === 'completed' || state.phase === 'awaiting_prescription') {
    return state;
  }
  if (state.phaseStartedAtMs && Number.isFinite(state.phaseStartedAtMs)) {
    return advanceIntervalStateByTime(plan, state, nowMs);
  }
  const currentStep = plan.steps[state.cursorIndex];
  if (!currentStep || currentStep.kind === 'awaiting_prescription') {
    return state;
  }
  const rem =
    state.phaseRemainingSec !== null && state.phaseRemainingSec > 0
      ? state.phaseRemainingSec
      : currentStep.durationSec;
  return buildStateForCursor(plan, state.cursorIndex, state.stationResults, {
    phaseRemainingSec: rem,
    phaseStartedAtMs: nowMs,
    totalRestSecExecuted: state.totalRestSecExecuted,
  });
}

export function pauseIntervalState(
  plan: IntervalExecutionPlan,
  state: MetconIntervalExecutionState,
  nowMs: number
): MetconIntervalExecutionState {
  if (!state.phaseStartedAtMs || !Number.isFinite(state.phaseStartedAtMs)) {
    return state;
  }
  const advanced = advanceIntervalStateByTime(plan, state, nowMs);
  if (advanced.phase === 'completed' || advanced.phase === 'awaiting_prescription') {
    return advanced;
  }
  return {
    ...advanced,
    phaseStartedAtMs: undefined,
  };
}

/**
 * Explicit user confirmation for a prescription-based station.
 * Strictly no-op unless the active cursor sits on an `awaiting_prescription` step
 * whose result is still `pending` (prevents double advancement).
 */
export function confirmPrescriptionStation(
  plan: IntervalExecutionPlan,
  state: MetconIntervalExecutionState,
  nowMs: number,
  autoStartNextTimed = true
): MetconIntervalExecutionState {
  if (state.phase !== 'awaiting_prescription') {
    return state;
  }
  const step = plan.steps[state.cursorIndex];
  if (!step || step.kind !== 'awaiting_prescription') {
    return state;
  }
  const nextResults = cloneStationResults(state.stationResults);
  const existing = nextResults[step.stationResultIndex];
  if (!existing || existing.status !== 'pending') {
    return state;
  }
  nextResults[step.stationResultIndex] = {
    ...existing,
    status: 'confirmed_manual',
    completedAtMs: nowMs,
  };

  const nextCursor = state.cursorIndex + 1;
  const nextStep = plan.steps[nextCursor];
  const shouldStart =
    autoStartNextTimed &&
    nextStep !== undefined &&
    (nextStep.kind === 'work' || nextStep.kind === 'rest');

  return buildStateForCursor(plan, nextCursor, nextResults, {
    phaseStartedAtMs: shouldStart ? nowMs : undefined,
    totalRestSecExecuted: state.totalRestSecExecuted,
  });
}

/**
 * Explicitly skips the current station (never counting it as completed) or skips
 * an active rest step to move to the next step deterministically.
 */
export function skipCurrentIntervalStep(
  plan: IntervalExecutionPlan,
  state: MetconIntervalExecutionState,
  nowMs: number,
  preserveRunningState = false
): MetconIntervalExecutionState {
  if (state.phase === 'completed') {
    return state;
  }
  const step = plan.steps[state.cursorIndex];
  if (!step) {
    return state;
  }
  const wasRunning = Boolean(state.phaseStartedAtMs) || preserveRunningState;
  const nextResults = cloneStationResults(state.stationResults);
  if (step.kind === 'work' || step.kind === 'awaiting_prescription') {
    const existing = nextResults[step.stationResultIndex];
    if (existing && existing.status === 'pending') {
      nextResults[step.stationResultIndex] = {
        ...existing,
        status: 'skipped',
        completedAtMs: nowMs,
      };
    }
  }

  const nextCursor = state.cursorIndex + 1;
  const nextStep = plan.steps[nextCursor];
  const shouldStart =
    wasRunning &&
    nextStep !== undefined &&
    (nextStep.kind === 'work' || nextStep.kind === 'rest');

  return buildStateForCursor(plan, nextCursor, nextResults, {
    phaseStartedAtMs: shouldStart ? nowMs : undefined,
    totalRestSecExecuted: state.totalRestSecExecuted,
  });
}

export function hasIntervalExecutionProgress(
  state?: MetconIntervalExecutionState
): boolean {
  if (!state) return false;
  if (state.cursorIndex > 0) return true;
  if (state.phaseStartedAtMs) return true;
  if (state.phase === 'completed') return true;
  if (
    state.phaseDurationSec !== null &&
    state.phaseRemainingSec !== null &&
    state.phaseRemainingSec < state.phaseDurationSec
  ) {
    return true;
  }
  return state.stationResults.some(s => s.status !== 'pending');
}

export function countCompletedIntervalStations(
  state?: MetconIntervalExecutionState
): {
  readonly completedCount: number;
  readonly skippedCount: number;
  readonly pendingCount: number;
  readonly totalCount: number;
  readonly allCompleted: boolean;
} {
  if (!state || state.stationResults.length === 0) {
    return {
      completedCount: 0,
      skippedCount: 0,
      pendingCount: 0,
      totalCount: 0,
      allCompleted: false,
    };
  }
  let completedCount = 0;
  let skippedCount = 0;
  let pendingCount = 0;
  for (const s of state.stationResults) {
    if (s.status === 'completed_by_timer' || s.status === 'confirmed_manual') {
      completedCount++;
    } else if (s.status === 'skipped') {
      skippedCount++;
    } else {
      pendingCount++;
    }
  }
  return {
    completedCount,
    skippedCount,
    pendingCount,
    totalCount: state.stationResults.length,
    allCompleted: completedCount === state.stationResults.length,
  };
}

export function computeIntervalTimerOutcome(
  state: MetconIntervalExecutionState | undefined,
  options?: { readonly explicitlyInterrupted?: boolean }
): MetconTimerOutcome {
  if (options?.explicitlyInterrupted) return 'interrupted';
  if (!state) return 'not_started';
  if (state.phase === 'completed') return 'protocol_finished';
  if (hasIntervalExecutionProgress(state)) return 'running';
  return 'not_started';
}

export function getIntervalNextStationPreview(
  plan: IntervalExecutionPlan,
  state: MetconIntervalExecutionState
): IntervalWorkStep | IntervalPrescriptionStep | null {
  for (let i = state.cursorIndex + 1; i < plan.steps.length; i++) {
    const step = plan.steps[i];
    if (step.kind === 'work' || step.kind === 'awaiting_prescription') {
      return step;
    }
  }
  return null;
}
