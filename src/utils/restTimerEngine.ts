import {
  PersistedRestTimerState,
  RestPeriodLog,
  WorkoutSessionLog,
} from '../types/workout';

export const DEFAULT_REST_IDLE_SECONDS = 90;
export const DEFAULT_REST_IDLE_LABEL = 'Recupero Super Serie';
export const INTERRUPTED_REST_MIN_RECORD_SEC = 3;

let idSequence = 0;

export function generateRestTimerId(now: number = Date.now()): string {
  idSequence = (idSequence + 1) % 1_000_000;
  const rand = Math.random().toString(36).slice(2, 7);
  return `rest_${now}_${idSequence}_${rand}`;
}

export type RestElapsedReason = 'live' | 'expired' | 'cancelled';

export interface DerivedRestTimerSnapshot {
  timerId?: string;
  totalSeconds: number;
  secondsRemaining: number;
  elapsedSeconds: number;
  isRunning: boolean;
  isPaused: boolean;
  label: string;
  nextUp?: string;
  startedAt?: number;
}

export interface RestClosureOutcome {
  kind: 'completed' | 'cancelled';
  restId: string;
  timestamp: number;
  targetSec: number;
  durationSec: number;
  label: string;
  minRecordSec: number;
}

export type PauseRestResult =
  | { kind: 'noop' }
  | { kind: 'updated'; timer: PersistedRestTimerState }
  | { kind: 'completed'; outcome: RestClosureOutcome };

export type AdjustRestResult =
  | { kind: 'noop' }
  | { kind: 'updated'; timer: PersistedRestTimerState }
  | { kind: 'completed'; outcome: RestClosureOutcome };

export type ReconcileRestResult =
  | { kind: 'idle' }
  | { kind: 'active'; timer: PersistedRestTimerState }
  | { kind: 'completed'; outcome: RestClosureOutcome };

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonNegativeFinite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

/**
 * Valida e normalizza uno stato timer persistito; scarta in modo sicuro
 * payload corrotti o incompleti restituendo null senza sollevare eccezioni.
 */
export function sanitizePersistedRestTimer(raw: unknown): PersistedRestTimerState | null {
  if (!isPlainObject(raw)) return null;

  if (typeof raw.id !== 'string' || raw.id.trim().length === 0) return null;
  if (raw.status !== 'running' && raw.status !== 'paused') return null;
  if (!isNonNegativeFinite(raw.startedAt) || raw.startedAt <= 0) return null;
  if (!isNonNegativeFinite(raw.targetDurationSeconds)) return null;
  if (!isNonNegativeFinite(raw.endsAt)) return null;
  if (!isNonNegativeFinite(raw.totalPausedMs)) return null;
  if (typeof raw.label !== 'string') return null;
  if (raw.nextUp !== undefined && typeof raw.nextUp !== 'string') return null;

  if (raw.status === 'paused') {
    if (!isNonNegativeFinite(raw.pausedAt) || raw.pausedAt <= 0) return null;
    if (!isNonNegativeFinite(raw.pausedRemainingMs)) return null;
    return {
      id: raw.id,
      status: 'paused',
      startedAt: raw.startedAt,
      targetDurationSeconds: Math.round(raw.targetDurationSeconds),
      endsAt: raw.endsAt,
      pausedAt: raw.pausedAt,
      pausedRemainingMs: raw.pausedRemainingMs,
      totalPausedMs: raw.totalPausedMs,
      label: raw.label,
      ...(raw.nextUp !== undefined ? { nextUp: raw.nextUp } : {}),
    };
  }

  if (raw.pausedAt !== undefined && raw.pausedAt !== null) return null;
  if (raw.pausedRemainingMs !== undefined && raw.pausedRemainingMs !== null) return null;

  return {
    id: raw.id,
    status: 'running',
    startedAt: raw.startedAt,
    targetDurationSeconds: Math.round(raw.targetDurationSeconds),
    endsAt: raw.endsAt,
    pausedAt: null,
    pausedRemainingMs: null,
    totalPausedMs: raw.totalPausedMs,
    label: raw.label,
    ...(raw.nextUp !== undefined ? { nextUp: raw.nextUp } : {}),
  };
}

export function createRestTimerState(params: {
  durationSeconds: number;
  label?: string;
  nextUp?: string;
  now?: number;
  id?: string;
}): PersistedRestTimerState {
  const now = params.now ?? Date.now();
  const safeDuration = Math.max(
    0,
    Math.round(Number.isFinite(params.durationSeconds) ? params.durationSeconds : 0)
  );
  const label = params.label ?? 'Recupero';
  return {
    id: params.id ?? generateRestTimerId(now),
    status: 'running',
    startedAt: now,
    targetDurationSeconds: safeDuration,
    endsAt: now + safeDuration * 1000,
    pausedAt: null,
    pausedRemainingMs: null,
    totalPausedMs: 0,
    label,
    ...(params.nextUp !== undefined ? { nextUp: params.nextUp } : {}),
  };
}

/**
 * Formula univoca del tempo di recupero effettivamente trascorso (ms):
 * - esclude tutti gli intervalli di pausa (totalPausedMs e pausa aperta corrente);
 * - usa esclusivamente timestamp assoluti;
 * - rispetta il limite dell'istante effettivo di completamento o annullamento.
 */
export function computeActiveRestElapsedMs(
  timer: PersistedRestTimerState,
  now: number,
  reason: RestElapsedReason = 'live'
): number {
  let effectiveEndMs: number;
  if (timer.status === 'paused' && timer.pausedAt !== null) {
    effectiveEndMs = timer.pausedAt;
  } else if (reason === 'expired') {
    effectiveEndMs = timer.endsAt;
  } else {
    effectiveEndMs = Math.min(now, timer.endsAt);
  }

  return Math.max(0, effectiveEndMs - timer.startedAt - timer.totalPausedMs);
}

/**
 * Converte i ms effettivi in secondi interi per difetto (Math.floor),
 * senza mai contabilizzare secondi non ancora interamente trascorsi.
 */
export function computeElapsedRestSeconds(
  timer: PersistedRestTimerState,
  now: number,
  reason: RestElapsedReason = 'live'
): number {
  return Math.floor(computeActiveRestElapsedMs(timer, now, reason) / 1000);
}

export function deriveRestTimerSnapshot(
  timer: PersistedRestTimerState | null | undefined,
  now: number = Date.now()
): DerivedRestTimerSnapshot {
  if (!timer) {
    return {
      totalSeconds: DEFAULT_REST_IDLE_SECONDS,
      secondsRemaining: 0,
      elapsedSeconds: 0,
      isRunning: false,
      isPaused: false,
      label: DEFAULT_REST_IDLE_LABEL,
    };
  }

  if (timer.status === 'paused') {
    const remainingMs = Math.max(0, timer.pausedRemainingMs ?? 0);
    return {
      timerId: timer.id,
      totalSeconds: timer.targetDurationSeconds,
      secondsRemaining: Math.ceil(remainingMs / 1000),
      elapsedSeconds: computeElapsedRestSeconds(timer, now, 'live'),
      isRunning: false,
      isPaused: true,
      label: timer.label,
      nextUp: timer.nextUp,
      startedAt: timer.startedAt,
    };
  }

  const remainingMs = Math.max(0, timer.endsAt - now);
  return {
    timerId: timer.id,
    totalSeconds: timer.targetDurationSeconds,
    secondsRemaining: Math.ceil(remainingMs / 1000),
    elapsedSeconds: computeElapsedRestSeconds(timer, now, remainingMs === 0 ? 'expired' : 'live'),
    isRunning: remainingMs > 0,
    isPaused: false,
    label: timer.label,
    nextUp: timer.nextUp,
    startedAt: timer.startedAt,
  };
}

export function pauseRestTimerState(
  timer: PersistedRestTimerState | null | undefined,
  now: number = Date.now()
): PauseRestResult {
  if (!timer || timer.status === 'paused') {
    return { kind: 'noop' };
  }

  if (now >= timer.endsAt) {
    return {
      kind: 'completed',
      outcome: {
        kind: 'completed',
        restId: timer.id,
        timestamp: timer.endsAt,
        targetSec: timer.targetDurationSeconds,
        durationSec: computeElapsedRestSeconds(timer, now, 'expired'),
        label: timer.label,
        minRecordSec: 0,
      },
    };
  }

  return {
    kind: 'updated',
    timer: {
      ...timer,
      status: 'paused',
      pausedAt: now,
      pausedRemainingMs: Math.max(0, timer.endsAt - now),
    },
  };
}

export function resumeRestTimerState(
  timer: PersistedRestTimerState | null | undefined,
  now: number = Date.now()
): PersistedRestTimerState | null {
  if (!timer) return null;
  if (timer.status !== 'paused') return timer;

  const pausedAt = timer.pausedAt ?? now;
  const pauseDeltaMs = Math.max(0, now - pausedAt);
  const remainingMs = Math.max(0, timer.pausedRemainingMs ?? 0);

  return {
    ...timer,
    status: 'running',
    pausedAt: null,
    pausedRemainingMs: null,
    totalPausedMs: timer.totalPausedMs + pauseDeltaMs,
    endsAt: now + remainingMs,
  };
}

export function adjustRestTimerState(
  timer: PersistedRestTimerState | null | undefined,
  extraSeconds: number,
  now: number = Date.now()
): AdjustRestResult {
  if (!timer) return { kind: 'noop' };

  const deltaSec = Math.trunc(extraSeconds);
  const deltaMs = deltaSec * 1000;
  const nextTargetDurationSeconds = Math.max(0, timer.targetDurationSeconds + deltaSec);

  if (timer.status === 'paused') {
    const nextRemainingMs = (timer.pausedRemainingMs ?? 0) + deltaMs;
    if (nextRemainingMs <= 0) {
      return {
        kind: 'completed',
        outcome: {
          kind: 'completed',
          restId: timer.id,
          timestamp: now,
          targetSec: nextTargetDurationSeconds,
          durationSec: computeElapsedRestSeconds(timer, now, 'live'),
          label: timer.label,
          minRecordSec: 0,
        },
      };
    }

    const basePausedAt = timer.pausedAt ?? now;
    return {
      kind: 'updated',
      timer: {
        ...timer,
        status: 'paused',
        targetDurationSeconds: nextTargetDurationSeconds,
        pausedRemainingMs: nextRemainingMs,
        endsAt: basePausedAt + nextRemainingMs,
      },
    };
  }

  // Se era già scaduto prima del click, finalizza alla scadenza reale originaria
  if (now >= timer.endsAt) {
    return {
      kind: 'completed',
      outcome: {
        kind: 'completed',
        restId: timer.id,
        timestamp: timer.endsAt,
        targetSec: timer.targetDurationSeconds,
        durationSec: computeElapsedRestSeconds(timer, now, 'expired'),
        label: timer.label,
        minRecordSec: 0,
      },
    };
  }

  const nextEndsAt = timer.endsAt + deltaMs;
  if (nextEndsAt <= now) {
    // La riduzione porta il timer a scadenza immediata all'istante effettivo now
    return {
      kind: 'completed',
      outcome: {
        kind: 'completed',
        restId: timer.id,
        timestamp: now,
        targetSec: nextTargetDurationSeconds,
        durationSec: computeElapsedRestSeconds(timer, now, 'cancelled'),
        label: timer.label,
        minRecordSec: 0,
      },
    };
  }

  return {
    kind: 'updated',
    timer: {
      ...timer,
      targetDurationSeconds: nextTargetDurationSeconds,
      endsAt: nextEndsAt,
    },
  };
}

export function reconcileRestTimerState(
  timer: PersistedRestTimerState | null | undefined,
  now: number = Date.now()
): ReconcileRestResult {
  if (!timer) return { kind: 'idle' };

  if (timer.status === 'running' && now >= timer.endsAt) {
    return {
      kind: 'completed',
      outcome: {
        kind: 'completed',
        restId: timer.id,
        timestamp: timer.endsAt,
        targetSec: timer.targetDurationSeconds,
        durationSec: computeElapsedRestSeconds(timer, now, 'expired'),
        label: timer.label,
        minRecordSec: 0,
      },
    };
  }

  return { kind: 'active', timer };
}

export function buildClosureOutcomeForTimer(
  timer: PersistedRestTimerState,
  now: number = Date.now(),
  minInterruptedSec: number = INTERRUPTED_REST_MIN_RECORD_SEC
): RestClosureOutcome {
  if (timer.status === 'running' && now >= timer.endsAt) {
    return {
      kind: 'completed',
      restId: timer.id,
      timestamp: timer.endsAt,
      targetSec: timer.targetDurationSeconds,
      durationSec: computeElapsedRestSeconds(timer, now, 'expired'),
      label: timer.label,
      minRecordSec: 0,
    };
  }

  const durationSec = computeElapsedRestSeconds(timer, now, 'cancelled');
  return {
    kind: 'cancelled',
    restId: timer.id,
    timestamp: now,
    targetSec: timer.targetDurationSeconds,
    durationSec,
    label: `${timer.label} (interrotto)`,
    minRecordSec: minInterruptedSec,
  };
}

/**
 * Applica in modo atomico e idempotente la registrazione del recupero chiuso
 * (completato o interrotto) alla sessione, aggiornando restPeriods,
 * totalActualRestSec, averageRestSec e activeRestTimer nella stessa transizione.
 */
export function applyRestOutcomeToSession(
  session: WorkoutSessionLog,
  outcome: RestClosureOutcome | null,
  nextTimer: PersistedRestTimerState | null | 'OMIT' = null
): WorkoutSessionLog {
  const existingPeriods = session.restPeriods || [];
  let updatedPeriods = existingPeriods;
  let updatedTotal = session.totalActualRestSec || 0;
  let updatedAvg = session.averageRestSec || 0;

  if (outcome) {
    const alreadyRecorded = existingPeriods.some(
      period => period.restId !== undefined && period.restId === outcome.restId
    );
    if (!alreadyRecorded && outcome.durationSec > outcome.minRecordSec) {
      const newPeriod: RestPeriodLog = {
        restId: outcome.restId,
        timestamp: outcome.timestamp,
        targetSec: outcome.targetSec,
        durationSec: outcome.durationSec,
        label: outcome.label,
      };
      updatedPeriods = [...existingPeriods, newPeriod];
      updatedTotal = updatedTotal + outcome.durationSec;
      updatedAvg =
        updatedPeriods.length > 0 ? Math.round(updatedTotal / updatedPeriods.length) : 0;
    }
  }

  if (nextTimer === 'OMIT') {
    const { activeRestTimer: _omitted, ...withoutActiveTimer } = session;
    return {
      ...withoutActiveTimer,
      totalActualRestSec: updatedTotal,
      averageRestSec: updatedAvg,
      restPeriods: updatedPeriods,
    };
  }

  return {
    ...session,
    totalActualRestSec: updatedTotal,
    averageRestSec: updatedAvg,
    restPeriods: updatedPeriods,
    activeRestTimer: nextTimer,
  };
}

/**
 * Ricostruisce e sanifica l'eventuale activeRestTimer di una sessione
 * al caricamento iniziale o dopo ripristino di un backup.
 */
export function reconcileSessionRestOnHydration(
  session: WorkoutSessionLog | null,
  now: number = Date.now()
): { session: WorkoutSessionLog | null; didChange: boolean } {
  if (!session) return { session: null, didChange: false };

  const rawTimer = session.activeRestTimer;
  if (rawTimer === undefined || rawTimer === null) {
    return { session, didChange: false };
  }

  const sanitized = sanitizePersistedRestTimer(rawTimer);
  if (!sanitized) {
    return {
      session: applyRestOutcomeToSession(session, null, null),
      didChange: true,
    };
  }

  const reconciled = reconcileRestTimerState(sanitized, now);
  if (reconciled.kind === 'completed') {
    return {
      session: applyRestOutcomeToSession(session, reconciled.outcome, null),
      didChange: true,
    };
  }

  const rawWasExact =
    sanitized === rawTimer ||
    (isPlainObject(rawTimer) &&
      rawTimer.status === sanitized.status &&
      rawTimer.targetDurationSeconds === sanitized.targetDurationSeconds);
  return {
    session: rawWasExact ? session : { ...session, activeRestTimer: sanitized },
    didChange: !rawWasExact,
  };
}

/**
 * Finalizza l'eventuale recupero attivo o in pausa prima della chiusura definitiva
 * della seduta (finishWorkout), rimuovendo activeRestTimer dal log archiviabile.
 */
export function finalizeSessionRestForArchive(
  session: WorkoutSessionLog,
  now: number = Date.now()
): WorkoutSessionLog {
  const sanitized = sanitizePersistedRestTimer(session.activeRestTimer);
  if (!sanitized) {
    return applyRestOutcomeToSession(session, null, 'OMIT');
  }
  const outcome = buildClosureOutcomeForTimer(sanitized, now, INTERRUPTED_REST_MIN_RECORD_SEC);
  return applyRestOutcomeToSession(session, outcome, 'OMIT');
}
