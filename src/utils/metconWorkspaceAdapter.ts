/**
 * Typed destination adapters for the future unified METCON Workspace (UX-2A).
 *
 * Bridges the pure workspace state model to the existing `WorkoutContext` and
 * `ActiveWorkoutView` contracts without modifying those modules or introducing
 * React dependencies.
 *
 * Enforces:
 * - Strict separation of `standalone`, `planned`, and `executed` destinations.
 * - `standalone`: invokes `startMetconWorkout(metconResultLog, sessionTitle?)`.
 * - `planned`: converts to `MetconConfig` and invokes `applyMetconToRoutine(routineId, config)`.
 *   - After `Genera -> Modifica` (`hasStructuralManualEdits === true` or non-generated origin),
 *     converts from the edited `draftMetcon` rather than stale `lastGeneratedResult`.
 *   - For `INTERVAL`, strictly enforces `isPersistableToRoutine` (when delegating to
 *     `toMetconConfig`) and deterministic `prescribedDurationSec > 0` from
 *     `buildIntervalExecutionPlan()` (never sentinel `0`, never `timeCapSec -> durationSec`).
 * - `executed`: never starts a second session; protects existing execution evidence on
 *   full replacements unless explicitly confirmed; preserves `elapsedTimeSec`,
 *   `roundsCompleted`, `partialReps`, `sensations`, `completionRecord`, and `intervalState`
 *   on in-place updates.
 */

import type {
  ExerciseVariant,
  MetconConfig,
  MetconMovementItem,
  MetconResultLog
} from '../types/workout';
import {
  resolveMetconCompletionRecord,
  resolveMetconExecutionStatus
} from './calorieCalculator';
import { buildIntervalExecutionPlan, resetIntervalState } from './intervalEngine';
import {
  toMetconConfig,
  toMetconResultLog,
  type AnyGeneratedMetcon
} from './metconGenerator';
import {
  hasMetconExecutionEvidence,
  sanitizeExplicitPositiveTimeCapSec
} from './metconContextLifecycle';
import {
  hasStructuralDraftChange,
  type MetconDraftOrigin
} from './metconWorkspaceState';

export type WorkspaceAdapterErrorCode =
  | 'execution_evidence_protected'
  | 'incomplete_proposal'
  | 'interval_missing_sequence'
  | 'interval_invalid_sequence'
  | 'interval_not_persistable'
  | 'missing_routine_id';

export type WorkspaceAdapterResult<T> =
  | { readonly ok: true; readonly value: T }
  | {
      readonly ok: false;
      readonly code: WorkspaceAdapterErrorCode;
      readonly message: string;
    };

export interface StandaloneWorkspaceCallbacks {
  readonly startMetconWorkout: (metcon: MetconResultLog, sessionTitle?: string) => void;
}

export interface PlannedWorkspaceCallbacks {
  readonly applyMetconToRoutine: (routineId: string, metconConfig: MetconConfig) => void;
}

export interface ExecutedWorkspaceCallbacks {
  readonly updateActiveSessionMetcon: (metcon: MetconResultLog) => void;
}

function cloneMovementItem(item: MetconMovementItem): MetconMovementItem {
  return {
    ...item,
    ...(item.semanticSnapshot !== undefined && item.semanticSnapshot !== null
      ? { semanticSnapshot: { ...item.semanticSnapshot } }
      : {})
  };
}

export function cloneMetconResultLogPreservingEmpty(
  log: MetconResultLog
): MetconResultLog {
  const cloned: MetconResultLog = {
    ...log,
    movements: Array.isArray(log.movements) ? log.movements.map(cloneMovementItem) : [],
    ...(log.intervalSequence
      ? {
          intervalSequence: {
            ...log.intervalSequence,
            stations: log.intervalSequence.stations.map(st => ({
              ...st,
              movements: st.movements.map(cloneMovementItem)
            }))
          }
        }
      : {}),
    ...(log.intervalState
      ? {
          intervalState: {
            ...log.intervalState,
            stationResults: log.intervalState.stationResults.map(sr => ({ ...sr }))
          }
        }
      : {}),
    ...(log.completionRecord ? { completionRecord: { ...log.completionRecord } } : {}),
    ...(log.generationMetadata ? { generationMetadata: { ...log.generationMetadata } } : {})
  };

  if (cloned.type === 'interval') {
    const validCap = sanitizeExplicitPositiveTimeCapSec(cloned.timeCapSec);
    if (validCap !== undefined) {
      cloned.timeCapSec = validCap;
    } else {
      delete cloned.timeCapSec;
    }
  }

  return cloned;
}

function buildGeneratedDraftId(draft: MetconResultLog, fallbackId?: string): string {
  if (typeof fallbackId === 'string' && fallbackId.trim().length > 0) {
    return fallbackId.trim();
  }
  const seed = draft.generationMetadata?.seed;
  if (typeof seed === 'string' && seed.trim().length > 0) {
    return `metcon-${draft.type}-${seed.trim()}`;
  }
  return `metcon-${draft.type}-${Date.now()}`;
}

/**
 * Pure conversion from workspace draft (+ optional unedited generated proposal) to
 * `MetconConfig` for routine persistence.
 * Never invents sentinel `0` or copies `timeCapSec` into `durationSec` for `INTERVAL`.
 */
export function convertWorkspaceDraftToMetconConfig(params: {
  readonly draft: MetconResultLog;
  readonly draftOrigin: MetconDraftOrigin;
  readonly hasStructuralManualEdits: boolean;
  readonly lastGeneratedResult?: AnyGeneratedMetcon | null;
  readonly variants?: readonly ExerciseVariant[];
  readonly fallbackId?: string;
}): WorkspaceAdapterResult<MetconConfig> {
  const {
    draft,
    draftOrigin,
    hasStructuralManualEdits,
    lastGeneratedResult,
    variants,
    fallbackId
  } = params;

  if (
    draftOrigin === 'generated' &&
    !hasStructuralManualEdits &&
    lastGeneratedResult != null
  ) {
    if (lastGeneratedResult.status !== 'complete') {
      return {
        ok: false,
        code: 'incomplete_proposal',
        message: `Impossibile salvare in scheda un Metcon incompleto (stato: ${lastGeneratedResult.status}).`
      };
    }
    try {
      const config = toMetconConfig(lastGeneratedResult, variants);
      // Preserve non-structural user edits (title / instructions) made after generation.
      return {
        ok: true,
        value: {
          ...config,
          title: draft.title.trim() || config.title,
          instructions: draft.instructions ?? config.instructions
        }
      };
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Impossibile convertire la proposta generata in MetconConfig.';
      return {
        ok: false,
        code:
          lastGeneratedResult.type === 'interval'
            ? 'interval_not_persistable'
            : 'incomplete_proposal',
        message
      };
    }
  }

  const clonedDraft = cloneMetconResultLogPreservingEmpty(draft);

  if (clonedDraft.type === 'interval') {
    if (!clonedDraft.intervalSequence) {
      return {
        ok: false,
        code: 'interval_missing_sequence',
        message: 'Impossibile salvare in scheda un Metcon INTERVAL privo di intervalSequence.'
      };
    }
    const planRes = buildIntervalExecutionPlan(clonedDraft.intervalSequence);
    if (!planRes.ok) {
      return {
        ok: false,
        code: 'interval_invalid_sequence',
        message:
          planRes.errors[0] ||
          'Impossibile salvare in scheda un Metcon INTERVAL con sequenza non valida.'
      };
    }
    const summary = planRes.value.durationSummary;
    const prescribedDurationSec = summary.prescribedDurationSec;
    if (
      summary.durationEvaluability !== 'evaluable' ||
      typeof prescribedDurationSec !== 'number' ||
      !Number.isFinite(prescribedDurationSec) ||
      prescribedDurationSec <= 0
    ) {
      return {
        ok: false,
        code: 'interval_not_persistable',
        message: `Impossibile salvare in scheda il Metcon INTERVAL: durata prescritta non deterministica (durationEvaluability="${summary.durationEvaluability}").`
      };
    }

    const validTimeCapSec = sanitizeExplicitPositiveTimeCapSec(clonedDraft.timeCapSec);
    return {
      ok: true,
      value: {
        id: buildGeneratedDraftId(clonedDraft, fallbackId),
        title: clonedDraft.title,
        type: 'interval',
        durationSec: prescribedDurationSec,
        targetRounds: clonedDraft.intervalSequence.rounds,
        ...(validTimeCapSec !== undefined ? { timeCapSec: validTimeCapSec } : {}),
        intervalSequence: clonedDraft.intervalSequence,
        movements: clonedDraft.movements,
        instructions: clonedDraft.instructions ?? '',
        ...(clonedDraft.generationMetadata
          ? { generationMetadata: { ...clonedDraft.generationMetadata } }
          : {})
      }
    };
  }

  const validTimeCapSec = sanitizeExplicitPositiveTimeCapSec(clonedDraft.timeCapSec);
  const durationSec =
    clonedDraft.type === 'free'
      ? 0
      : validTimeCapSec ?? 0;

  return {
    ok: true,
    value: {
      id: buildGeneratedDraftId(clonedDraft, fallbackId),
      title: clonedDraft.title,
      type: clonedDraft.type,
      durationSec,
      ...(clonedDraft.targetRounds !== undefined ? { targetRounds: clonedDraft.targetRounds } : {}),
      ...(clonedDraft.type !== 'free' && validTimeCapSec !== undefined
        ? { timeCapSec: validTimeCapSec }
        : {}),
      ...(clonedDraft.type === 'emom' && clonedDraft.emomIntervalSec !== undefined
        ? { emomIntervalSec: clonedDraft.emomIntervalSec }
        : {}),
      ...(clonedDraft.type === 'emom' && clonedDraft.emomMode !== undefined
        ? { emomMode: clonedDraft.emomMode }
        : {}),
      movements: clonedDraft.movements,
      instructions: clonedDraft.instructions ?? '',
      ...(clonedDraft.generationMetadata
        ? { generationMetadata: { ...clonedDraft.generationMetadata } }
        : {})
    }
  };
}

/**
 * Standalone destination adapter: starts a new standalone METCON session.
 */
export function applyStandaloneMetcon(params: {
  readonly draft: MetconResultLog;
  readonly draftOrigin: MetconDraftOrigin;
  readonly hasStructuralManualEdits?: boolean;
  readonly lastGeneratedResult?: AnyGeneratedMetcon | null;
  readonly variants?: readonly ExerciseVariant[];
  readonly sessionTitle?: string;
  readonly callbacks: StandaloneWorkspaceCallbacks;
}): WorkspaceAdapterResult<MetconResultLog> {
  const {
    draft,
    draftOrigin,
    hasStructuralManualEdits = false,
    lastGeneratedResult,
    variants,
    sessionTitle,
    callbacks
  } = params;

  let payload: MetconResultLog;

  if (
    draftOrigin === 'generated' &&
    !hasStructuralManualEdits &&
    lastGeneratedResult != null
  ) {
    if (lastGeneratedResult.status !== 'complete') {
      return {
        ok: false,
        code: 'incomplete_proposal',
        message: `Impossibile avviare un Metcon incompleto (stato: ${lastGeneratedResult.status}).`
      };
    }
    try {
      const converted = toMetconResultLog(lastGeneratedResult, variants);
      payload = {
        ...converted,
        title: draft.title.trim() || converted.title,
        instructions: draft.instructions ?? converted.instructions,
        sensations: draft.sensations ?? converted.sensations
      };
    } catch (err) {
      return {
        ok: false,
        code: 'interval_invalid_sequence',
        message:
          err instanceof Error
            ? err.message
            : 'Impossibile convertire la proposta generata in MetconResultLog.'
      };
    }
  } else {
    payload = cloneMetconResultLogPreservingEmpty(draft);
  }

  payload = {
    ...payload,
    elapsedTimeSec: 0,
    roundsCompleted: 0,
    partialReps: 0,
    finishedBeforeCap: false,
    activeTimerStartedAt: undefined,
    completionRecord: undefined,
    executionStatus: 'planned'
  };

  callbacks.startMetconWorkout(payload, sessionTitle);
  return { ok: true, value: payload };
}

/**
 * Planned destination adapter: persists a `MetconConfig` into an existing routine.
 */
export function applyPlannedMetconToRoutine(params: {
  readonly routineId: string;
  readonly draft: MetconResultLog;
  readonly draftOrigin: MetconDraftOrigin;
  readonly hasStructuralManualEdits: boolean;
  readonly lastGeneratedResult?: AnyGeneratedMetcon | null;
  readonly variants?: readonly ExerciseVariant[];
  readonly fallbackId?: string;
  readonly callbacks: PlannedWorkspaceCallbacks;
}): WorkspaceAdapterResult<MetconConfig> {
  if (typeof params.routineId !== 'string' || params.routineId.trim().length === 0) {
    return {
      ok: false,
      code: 'missing_routine_id',
      message: 'Impossibile salvare in scheda: routineId mancante.'
    };
  }

  const converted = convertWorkspaceDraftToMetconConfig({
    draft: params.draft,
    draftOrigin: params.draftOrigin,
    hasStructuralManualEdits: params.hasStructuralManualEdits,
    lastGeneratedResult: params.lastGeneratedResult,
    variants: params.variants,
    fallbackId: params.fallbackId
  });
  if (!converted.ok) {
    return converted;
  }

  params.callbacks.applyMetconToRoutine(params.routineId.trim(), converted.value);
  return converted;
}

/**
 * Executed destination adapter: updates the METCON of the currently active session.
 *
 * Guarantees:
 * - Never starts a second workout session.
 * - Blocks reconfiguration (`sourceAction === 'replace'` or protocol transition)
 *   when `currentSessionMetcon` contains execution evidence unless `confirmOverwriteExecutionEvidence === true`.
 * - On reconfiguration: enforces ATOMIC RESET of execution state (`elapsedTimeSec: 0`,
 *   `roundsCompleted: 0`, `partialReps: 0`, `activeTimerStartedAt: undefined`,
 *   `completionRecord: undefined`, `executionStatus: 'planned'`, interval state reset,
 *   sensations cleared unless explicitly replaced, format-specific cleanup).
 * - During in-place same-protocol edits (`sourceAction === 'edit'`), preserves `elapsedTimeSec`,
 *   `roundsCompleted`, `partialReps`, `sensations`, and `intervalState` (for `interval`),
 *   and invalidates/reevaluates `completionRecord` on structural changes.
 */
export function applyExecutedSessionMetcon(params: {
  readonly currentSessionMetcon?: MetconResultLog;
  readonly draft: MetconResultLog;
  readonly sourceAction: 'replace' | 'edit';
  readonly draftOrigin: MetconDraftOrigin;
  readonly hasStructuralManualEdits?: boolean;
  readonly lastGeneratedResult?: AnyGeneratedMetcon | null;
  readonly variants?: readonly ExerciseVariant[];
  readonly confirmOverwriteExecutionEvidence?: boolean;
  readonly callbacks: ExecutedWorkspaceCallbacks;
}): WorkspaceAdapterResult<MetconResultLog> {
  const {
    currentSessionMetcon,
    draft,
    sourceAction,
    draftOrigin,
    hasStructuralManualEdits = false,
    lastGeneratedResult,
    variants,
    confirmOverwriteExecutionEvidence,
    callbacks
  } = params;

  const isProtocolChange =
    currentSessionMetcon !== undefined && draft.type !== currentSessionMetcon.type;
  const isReconfiguration =
    !currentSessionMetcon ||
    sourceAction === 'replace' ||
    isProtocolChange;

  if (
    isReconfiguration &&
    hasMetconExecutionEvidence(currentSessionMetcon) &&
    confirmOverwriteExecutionEvidence !== true
  ) {
    return {
      ok: false,
      code: 'execution_evidence_protected',
      message:
        'Il METCON della seduta attiva contiene già dati di esecuzione. Conferma esplicitamente la sovrascrittura per sostituirlo.'
    };
  }

  let nextLog: MetconResultLog;

  if (
    sourceAction === 'replace' &&
    draftOrigin === 'generated' &&
    !hasStructuralManualEdits &&
    lastGeneratedResult != null
  ) {
    if (lastGeneratedResult.status !== 'complete') {
      return {
        ok: false,
        code: 'incomplete_proposal',
        message: `Impossibile applicare un Metcon incompleto (stato: ${lastGeneratedResult.status}).`
      };
    }
    try {
      const converted = toMetconResultLog(lastGeneratedResult, variants);
      nextLog = {
        ...converted,
        title: draft.title.trim() || converted.title,
        instructions: draft.instructions ?? converted.instructions,
        sensations: draft.sensations ?? converted.sensations
      };
    } catch (err) {
      return {
        ok: false,
        code: 'interval_invalid_sequence',
        message:
          err instanceof Error
            ? err.message
            : 'Impossibile convertire la proposta generata in MetconResultLog.'
      };
    }
  } else {
    nextLog = cloneMetconResultLogPreservingEmpty(draft);
  }

  if (isReconfiguration) {
    const freshIntervalState =
      nextLog.type === 'interval' && nextLog.intervalSequence
        ? resetIntervalState(nextLog.intervalSequence) ?? undefined
        : undefined;

    const sanitizedSensations =
      isProtocolChange || sourceAction === 'replace'
        ? typeof draft.sensations === 'string' &&
          draft.sensations.length > 0 &&
          draft.sensations !== currentSessionMetcon?.sensations
          ? draft.sensations
          : ''
        : typeof draft.sensations === 'string'
          ? draft.sensations
          : '';

    nextLog = {
      ...nextLog,
      elapsedTimeSec: 0,
      roundsCompleted: 0,
      partialReps: 0,
      finishedBeforeCap: false,
      activeTimerStartedAt: undefined,
      completionRecord: undefined,
      executionStatus: 'planned',
      sensations: sanitizedSensations,
      ...(nextLog.type === 'interval' ? { intervalState: freshIntervalState } : {})
    };

    if (nextLog.type !== 'emom') {
      delete nextLog.emomIntervalSec;
      delete nextLog.emomMode;
    }
    if (nextLog.type !== 'interval') {
      delete nextLog.intervalSequence;
      delete nextLog.intervalState;
    }
    if (nextLog.type === 'free') {
      delete nextLog.timeCapSec;
      delete nextLog.targetRounds;
    } else if (nextLog.type === 'amrap') {
      delete nextLog.targetRounds;
    }
    if (nextLog.type !== 'for_time') {
      delete nextLog.finishedBeforeCap;
    }
  } else if (currentSessionMetcon) {
    const sameProtocol = nextLog.type === currentSessionMetcon.type;
    const nowMs = Date.now();
    let preservedFinishedBeforeCap = false;
    if (sameProtocol && nextLog.type === 'for_time' && currentSessionMetcon.finishedBeforeCap) {
      preservedFinishedBeforeCap = nextLog.targetRounds
        ? (currentSessionMetcon.roundsCompleted || 0) >= nextLog.targetRounds
        : true;
    }

    const baseEditedLog: MetconResultLog = {
      ...nextLog,
      elapsedTimeSec: currentSessionMetcon.elapsedTimeSec,
      roundsCompleted: currentSessionMetcon.roundsCompleted,
      partialReps: currentSessionMetcon.partialReps,
      sensations:
        typeof nextLog.sensations === 'string' && nextLog.sensations.length > 0
          ? nextLog.sensations
          : currentSessionMetcon.sensations,
      finishedBeforeCap: preservedFinishedBeforeCap,
      activeTimerStartedAt: currentSessionMetcon.activeTimerStartedAt,
      ...(nextLog.type === 'interval' &&
      currentSessionMetcon.type === 'interval' &&
      currentSessionMetcon.intervalState
        ? {
            intervalState: {
              ...currentSessionMetcon.intervalState,
              stationResults: currentSessionMetcon.intervalState.stationResults.map(sr => ({
                ...sr
              }))
            }
          }
        : {})
    };

    const isUnchangedForCompletion =
      !hasStructuralDraftChange(currentSessionMetcon, baseEditedLog) &&
      currentSessionMetcon.roundsCompleted === baseEditedLog.roundsCompleted &&
      currentSessionMetcon.partialReps === baseEditedLog.partialReps;

    let nextCompletionRecord: MetconResultLog['completionRecord'] = undefined;
    if (currentSessionMetcon.completionRecord) {
      if (isUnchangedForCompletion) {
        nextCompletionRecord = { ...currentSessionMetcon.completionRecord };
      } else if (sameProtocol) {
        const reevaluated = resolveMetconCompletionRecord(baseEditedLog, nowMs, {
          userConfirmedComplete: false
        });
        nextCompletionRecord =
          reevaluated.timerOutcome === 'running' || reevaluated.timerOutcome === 'not_started'
            ? undefined
            : reevaluated;
      }
    }

    const { completionRecord: _ignored, ...logWithoutCompletion } = baseEditedLog;
    nextLog = {
      ...logWithoutCompletion,
      executionStatus: resolveMetconExecutionStatus(baseEditedLog, nowMs),
      ...(nextCompletionRecord ? { completionRecord: nextCompletionRecord } : {})
    };
  }

  callbacks.updateActiveSessionMetcon(nextLog);
  return { ok: true, value: nextLog };
}
