import {
  MetconEmomMode,
  MetconMovementItem,
  MetconProtocolType,
  MetconResultLog
} from '../types/workout';
import type {
  ConditioningProfileRuleSet,
  ConditioningProfileWorkRestCharacter,
  ContinuousTemporalFeasibilityReport,
  EmomMovementTemporalEvaluation,
  EmomTemporalFeasibilityReport,
  MetconEngineSupportedProfileFormat,
  MetconProtocolFamily,
  MetconProtocolProfileCoherenceReport,
  MetconProtocolWorkRestCompatibility,
  MetconTemporalFeasibilityReport,
  MetconTemporalFeasibilityStatus
} from '../types/metconEngine';
import type { MetconTimerOutcome } from '../types/metconDomain';
import { getDefaultTimerStrategyForProtocol } from './metconDomainContracts';
import { buildIntervalExecutionPlan } from './intervalEngine';

export const TABATA_WORK_SEC = 20;
export const TABATA_REST_SEC = 10;
export const TABATA_CYCLE_SEC = TABATA_WORK_SEC + TABATA_REST_SEC; // 30s
export const TABATA_DEFAULT_ROUNDS = 8; // 240s (4 min)

export const EMOM_DEFAULT_INTERVAL_SEC = 60;
export const EMOM_SUPPORTED_INTERVALS_SEC = [30, 45, 60, 90, 120] as const;
export const VALID_METCON_EMOM_MODES: ReadonlySet<MetconEmomMode> = new Set([
  'alternating_station',
  'all_movements'
]);

export interface EmomTimingInput {
  movementsCount: number;
  targetRounds: number;
  emomIntervalSec?: number;
  emomMode?: MetconEmomMode;
}

export interface EmomTimingResult {
  effectiveMode: MetconEmomMode;
  isModeLegacyFallback: boolean;
  movementsCount: number;
  targetRounds: number;
  intervalSec: number;
  totalIntervals: number;
  totalDurationSec: number;
  totalDurationMin: number;
}

export type EmomTimingValidationResult =
  | { ok: true; value: EmomTimingResult }
  | { ok: false; error: string };

export interface EmomIntervalSnapshot {
  currentInterval: number;
  totalIntervals: number;
  secondsLeftInCurrentInterval: number;
  currentRotation: number;
  currentExerciseIndex: number;
  progressPct: number;
  isFinished: boolean;
}

export function resolveEffectiveEmomMode(emomMode?: MetconEmomMode): MetconEmomMode {
  if (emomMode === undefined) return 'alternating_station';
  if (VALID_METCON_EMOM_MODES.has(emomMode)) return emomMode;
  throw new Error(`Modalità EMOM non valida: ${String(emomMode)}`);
}

export function validateEmomTimingInput(input: EmomTimingInput): string | null {
  if (
    typeof input.movementsCount !== 'number' ||
    !Number.isInteger(input.movementsCount) ||
    input.movementsCount < 1
  ) {
    return 'Il numero di movimenti EMOM deve essere un intero positivo (>= 1).';
  }
  if (
    typeof input.targetRounds !== 'number' ||
    !Number.isInteger(input.targetRounds) ||
    input.targetRounds < 1
  ) {
    return 'Il numero di rotazioni/intervalli EMOM deve essere un intero positivo (>= 1).';
  }
  if (
    input.emomIntervalSec !== undefined &&
    (typeof input.emomIntervalSec !== 'number' ||
      !Number.isFinite(input.emomIntervalSec) ||
      input.emomIntervalSec <= 0)
  ) {
    return 'La durata dell’intervallo EMOM deve essere un numero finito positivo (> 0s).';
  }
  if (
    input.emomMode !== undefined &&
    !VALID_METCON_EMOM_MODES.has(input.emomMode)
  ) {
    return `Modalità EMOM non valida: ${String(input.emomMode)}.`;
  }
  return null;
}

export function tryComputeEmomTiming(input: EmomTimingInput): EmomTimingValidationResult {
  const err = validateEmomTimingInput(input);
  if (err) {
    return { ok: false, error: err };
  }

  const isModeLegacyFallback = input.emomMode === undefined;
  const effectiveMode = resolveEffectiveEmomMode(input.emomMode);
  const intervalSec =
    input.emomIntervalSec === undefined ? EMOM_DEFAULT_INTERVAL_SEC : input.emomIntervalSec;
  const totalIntervals =
    effectiveMode === 'alternating_station'
      ? input.movementsCount * input.targetRounds
      : input.targetRounds;
  const totalDurationSec = totalIntervals * intervalSec;
  const totalDurationMin = totalDurationSec / 60;

  if (
    !Number.isFinite(totalIntervals) ||
    !Number.isSafeInteger(totalIntervals) ||
    totalIntervals < 1 ||
    !Number.isFinite(totalDurationSec) ||
    totalDurationSec <= 0 ||
    !Number.isFinite(totalDurationMin)
  ) {
    return {
      ok: false,
      error: 'I parametri EMOM producono una durata totale non valida o non finita.'
    };
  }

  return {
    ok: true,
    value: {
      effectiveMode,
      isModeLegacyFallback,
      movementsCount: input.movementsCount,
      targetRounds: input.targetRounds,
      intervalSec,
      totalIntervals,
      totalDurationSec,
      totalDurationMin
    }
  };
}

export function computeEmomTiming(input: EmomTimingInput): EmomTimingResult {
  const res = tryComputeEmomTiming(input);
  if (!res.ok) {
    throw new Error(res.error);
  }
  return res.value;
}

/**
 * Deterministically picks the complete rotation count closest to the requested duration
 * for an `alternating_station` EMOM without enforcing an arbitrary minimum of 2 rotations.
 * Equidistant ties break conservatively downward to avoid unnecessary duration overruns.
 */
export function resolveEmomRotationsForRequestedDuration(
  requestedDurationSec: number,
  stationsCount: number,
  intervalSec: number = EMOM_DEFAULT_INTERVAL_SEC
): number {
  if (
    typeof requestedDurationSec !== 'number' ||
    !Number.isFinite(requestedDurationSec) ||
    requestedDurationSec <= 0
  ) {
    throw new Error('La durata richiesta per l’EMOM deve essere finita e positiva.');
  }
  if (typeof stationsCount !== 'number' || !Number.isInteger(stationsCount) || stationsCount < 1) {
    throw new Error('Il numero di stazioni EMOM deve essere un intero positivo (>= 1).');
  }
  if (typeof intervalSec !== 'number' || !Number.isFinite(intervalSec) || intervalSec <= 0) {
    throw new Error('La durata dell’intervallo EMOM deve essere finita e positiva.');
  }

  const rotationDurationSec = stationsCount * intervalSec;
  const exactRotations = requestedDurationSec / rotationDurationSec;
  if (!Number.isFinite(exactRotations) || exactRotations <= 0) {
    throw new Error('Impossibile determinare un numero valido di rotazioni EMOM.');
  }

  const floorRot = Math.floor(exactRotations);
  const ceilRot = Math.ceil(exactRotations);
  if (floorRot < 1) {
    return 1;
  }

  const diffFloor = Math.abs(requestedDurationSec - floorRot * rotationDurationSec);
  const diffCeil = Math.abs(ceilRot * rotationDurationSec - requestedDurationSec);
  return diffCeil < diffFloor ? ceilRot : floorRot;
}

export interface EmomExactPlan {
  emomMode: MetconEmomMode;
  intervalSec: number;
  targetRounds: number;
  totalIntervals: number;
  totalDurationSec: number;
  totalDurationMin: number;
  availableSecPerMovement: number;
}

const DEFAULT_ALTERNATING_INTERVAL_PRIORITY: readonly number[] = [60, 45, 90, 30, 120];
const DEFAULT_ALL_MOVEMENTS_INTERVAL_PRIORITY: readonly number[] = [60, 90, 45, 120, 30];

/**
 * Resolves all exact EMOM timing plans for a requested duration (in minutes) and movement count
 * where totalDurationSec matches requestedDurationMin * 60 without silent rounding or shrinking.
 */
export function resolveExactEmomPlansForDuration(params: {
  requestedDurationMin: number;
  movementsCount: number;
  preferredMode?: MetconEmomMode;
  preferredIntervalSec?: number;
}): EmomExactPlan[] {
  const {
    requestedDurationMin,
    movementsCount,
    preferredMode,
    preferredIntervalSec
  } = params;

  if (
    typeof requestedDurationMin !== 'number' ||
    !Number.isFinite(requestedDurationMin) ||
    requestedDurationMin <= 0
  ) {
    return [];
  }
  if (
    typeof movementsCount !== 'number' ||
    !Number.isInteger(movementsCount) ||
    movementsCount < 1
  ) {
    return [];
  }
  if (preferredMode !== undefined && !VALID_METCON_EMOM_MODES.has(preferredMode)) {
    return [];
  }
  if (
    preferredIntervalSec !== undefined &&
    (typeof preferredIntervalSec !== 'number' ||
      !Number.isInteger(preferredIntervalSec) ||
      preferredIntervalSec <= 0)
  ) {
    return [];
  }

  const requestedDurationSec = Math.round(requestedDurationMin * 60);
  if (Math.abs(requestedDurationSec - requestedDurationMin * 60) > 1e-6 || requestedDurationSec <= 0) {
    return [];
  }

  const modesToTry: readonly MetconEmomMode[] =
    preferredMode !== undefined
      ? [preferredMode]
      : ['alternating_station', 'all_movements'];

  const plans: EmomExactPlan[] = [];

  for (const mode of modesToTry) {
    const intervalsToTry: readonly number[] =
      preferredIntervalSec !== undefined
        ? [preferredIntervalSec]
        : mode === 'alternating_station'
        ? DEFAULT_ALTERNATING_INTERVAL_PRIORITY
        : DEFAULT_ALL_MOVEMENTS_INTERVAL_PRIORITY;

    for (const intervalSec of intervalsToTry) {
      let targetRounds: number;
      if (mode === 'alternating_station') {
        const rotationSec = movementsCount * intervalSec;
        if (rotationSec <= 0 || requestedDurationSec % rotationSec !== 0) {
          continue;
        }
        targetRounds = requestedDurationSec / rotationSec;
      } else {
        if (requestedDurationSec % intervalSec !== 0) {
          continue;
        }
        targetRounds = requestedDurationSec / intervalSec;
      }

      if (!Number.isInteger(targetRounds) || targetRounds < 1) {
        continue;
      }

      const timing = tryComputeEmomTiming({
        movementsCount,
        targetRounds,
        emomIntervalSec: intervalSec,
        emomMode: mode
      });
      if (!timing.ok || timing.value.totalDurationSec !== requestedDurationSec) {
        continue;
      }

      plans.push({
        emomMode: timing.value.effectiveMode,
        intervalSec: timing.value.intervalSec,
        targetRounds: timing.value.targetRounds,
        totalIntervals: timing.value.totalIntervals,
        totalDurationSec: timing.value.totalDurationSec,
        totalDurationMin: timing.value.totalDurationMin,
        availableSecPerMovement:
          timing.value.effectiveMode === 'alternating_station'
            ? timing.value.intervalSec
            : timing.value.intervalSec / movementsCount
      });
    }
  }

  return plans;
}

export function formatEmomDurationLabel(totalDurationSec: number): string {
  if (typeof totalDurationSec !== 'number' || !Number.isFinite(totalDurationSec) || totalDurationSec < 0) {
    return '—';
  }
  const roundedSec = Math.round(totalDurationSec);
  if (roundedSec === 0) return '0s';
  if (roundedSec % 60 === 0) {
    return `${roundedSec / 60} min`;
  }
  if (roundedSec < 60) {
    return `${roundedSec}s`;
  }
  const mins = Math.floor(roundedSec / 60);
  const secs = roundedSec % 60;
  return `${mins}m ${secs}s`;
}

/**
 * Runtime resolver for persisted/historical MetconResultLog records.
 * - Preserves documented legacy compatibility when optional fields (`emomMode`,
 *   `emomIntervalSec`, or omitted `targetRounds`) are absent (`undefined`), without mutating source.
 * - Rejects structurally invalid configurations (missing/empty movements, non-positive or
 *   non-integer present `targetRounds`, invalid `emomIntervalSec`, or unknown `emomMode`)
 *   without inventing fallback numbers.
 */
export function resolveEmomTimingForRuntime(
  metcon: Pick<MetconResultLog, 'movements' | 'targetRounds' | 'emomIntervalSec' | 'emomMode'>
): EmomTimingValidationResult {
  if (!Array.isArray(metcon.movements)) {
    return {
      ok: false,
      error: 'La configurazione EMOM è priva della lista movimenti.'
    };
  }

  const movementsCount = metcon.movements.length;
  const targetRounds = metcon.targetRounds === undefined ? 3 : metcon.targetRounds;

  return tryComputeEmomTiming({
    movementsCount,
    targetRounds,
    emomIntervalSec: metcon.emomIntervalSec,
    emomMode: metcon.emomMode
  });
}

export function getEmomIntervalSnapshot(
  timing: EmomTimingResult,
  rawElapsedSec: number
): EmomIntervalSnapshot {
  const safeElapsed = Math.max(0, Math.floor(rawElapsedSec || 0));
  const currentInterval = Math.min(
    timing.totalIntervals,
    Math.floor(safeElapsed / timing.intervalSec) + 1
  );
  const isFinished = safeElapsed >= timing.totalDurationSec;
  const secondsLeftInCurrentInterval = isFinished
    ? 0
    : timing.intervalSec - (safeElapsed % timing.intervalSec);
  const currentRotation =
    timing.effectiveMode === 'alternating_station'
      ? Math.floor((currentInterval - 1) / timing.movementsCount) + 1
      : currentInterval;
  const currentExerciseIndex =
    timing.effectiveMode === 'alternating_station'
      ? (currentInterval - 1) % timing.movementsCount
      : 0;
  const progressPct = isFinished
    ? 100
    : ((timing.intervalSec - secondsLeftInCurrentInterval) / timing.intervalSec) * 100;

  return {
    currentInterval,
    totalIntervals: timing.totalIntervals,
    secondsLeftInCurrentInterval,
    currentRotation,
    currentExerciseIndex,
    progressPct,
    isFinished
  };
}

export type TabataPhase = 'work' | 'rest';

export type TabataTimingSource = 'target_rounds' | 'legacy_time_cap' | 'legacy_default';

export interface TabataTimingResult {
  totalRounds: number;
  completeCycles: number;
  isPartialFinalRound: boolean;
  totalDurationSec: number;
  source: TabataTimingSource;
}

export type TabataTimingValidationResult =
  | { ok: true; value: TabataTimingResult }
  | { ok: false; error: string };

export interface TabataSnapshot {
  phase: TabataPhase;
  phaseRemainingSec: number;
  phaseDurationSec: number;
  phaseProgressPct: number;
  currentRound: number;
  totalRounds: number;
  totalDurationSec: number;
  elapsedSec: number;
  isPartialFinalRound: boolean;
  isCompleted: boolean;
}

export const AMRAP_DEFAULT_DURATION_SEC = 480;
export const ROUNDS_CAP_DEFAULT_WINDOW_SEC = 600;

/**
 * Runtime resolver for Tabata configurations:
 * 1. Explicit `targetRounds` is primary (must be a finite positive integer >= 1) and
 *    is never overwritten by `timeCapSec`. Invalid present `targetRounds` returns a
 *    controlled error without falling back to `timeCapSec` or default 8 rounds.
 * 2. When `targetRounds` is omitted (`undefined`) and legacy `timeCapSec` is present,
 *    `timeCapSec` must be a finite positive integer (> 0s). Non-multiples of 30s are
 *    preserved verbatim without silent rounding (`isPartialFinalRound: true`), and
 *    invalid present `timeCapSec` returns a controlled error.
 * 3. When both `targetRounds` and `timeCapSec` are omitted, defaults to 8 rounds (240s).
 */
export function resolveTabataTimingForRuntime(
  metcon: Pick<MetconResultLog, 'timeCapSec' | 'targetRounds'>
): TabataTimingValidationResult {
  if (metcon.targetRounds !== undefined) {
    if (
      typeof metcon.targetRounds !== 'number' ||
      !Number.isSafeInteger(metcon.targetRounds) ||
      metcon.targetRounds < 1
    ) {
      return {
        ok: false,
        error: 'Il numero di round Tabata deve essere un intero sicuro positivo (>= 1).'
      };
    }
    const totalRounds = metcon.targetRounds;
    const totalDurationSec = totalRounds * TABATA_CYCLE_SEC;
    if (
      !Number.isSafeInteger(totalDurationSec) ||
      totalDurationSec <= 0
    ) {
      return {
        ok: false,
        error: 'I parametri Tabata producono una durata totale non valida o non sicura.'
      };
    }
    return {
      ok: true,
      value: {
        totalRounds,
        completeCycles: totalRounds,
        isPartialFinalRound: false,
        totalDurationSec,
        source: 'target_rounds'
      }
    };
  }

  if (metcon.timeCapSec !== undefined) {
    if (
      typeof metcon.timeCapSec !== 'number' ||
      !Number.isSafeInteger(metcon.timeCapSec) ||
      metcon.timeCapSec <= 0
    ) {
      return {
        ok: false,
        error: 'La durata Tabata legacy (timeCapSec) deve essere un intero sicuro positivo (> 0s).'
      };
    }
    const totalDurationSec = metcon.timeCapSec;
    const completeCycles = Math.floor(totalDurationSec / TABATA_CYCLE_SEC);
    const totalRounds = Math.max(1, Math.ceil(totalDurationSec / TABATA_CYCLE_SEC));
    if (
      !Number.isSafeInteger(completeCycles) ||
      !Number.isSafeInteger(totalRounds) ||
      !Number.isSafeInteger(totalDurationSec) ||
      totalDurationSec <= 0 ||
      totalRounds < 1
    ) {
      return {
        ok: false,
        error: 'La durata Tabata legacy produce valori non sicuri.'
      };
    }
    return {
      ok: true,
      value: {
        totalRounds,
        completeCycles,
        isPartialFinalRound: totalDurationSec % TABATA_CYCLE_SEC !== 0,
        totalDurationSec,
        source: 'legacy_time_cap'
      }
    };
  }

  return {
    ok: true,
    value: {
      totalRounds: TABATA_DEFAULT_ROUNDS,
      completeCycles: TABATA_DEFAULT_ROUNDS,
      isPartialFinalRound: false,
      totalDurationSec: TABATA_DEFAULT_ROUNDS * TABATA_CYCLE_SEC,
      source: 'legacy_default'
    }
  };
}

export function getTabataTotalDurationSec(
  metcon: Pick<MetconResultLog, 'timeCapSec' | 'targetRounds'>
): number | undefined {
  const timing = resolveTabataTimingForRuntime(metcon);
  return timing.ok ? timing.value.totalDurationSec : undefined;
}

export function tryComputeTabataSnapshot(
  metcon: Pick<MetconResultLog, 'timeCapSec' | 'targetRounds'>,
  rawElapsedSec: number
): TabataSnapshot | null {
  const timing = resolveTabataTimingForRuntime(metcon);
  if (!timing.ok) {
    return null;
  }
  const { totalDurationSec, totalRounds, isPartialFinalRound } = timing.value;
  const elapsedSec = Math.max(0, Math.min(Math.floor(rawElapsedSec || 0), totalDurationSec));
  const isCompleted = elapsedSec >= totalDurationSec;

  if (isCompleted) {
    return {
      phase: 'rest',
      phaseRemainingSec: 0,
      phaseDurationSec: TABATA_REST_SEC,
      phaseProgressPct: 100,
      currentRound: totalRounds,
      totalRounds,
      totalDurationSec,
      elapsedSec,
      isPartialFinalRound,
      isCompleted: true
    };
  }

  const cycleIndex = Math.floor(elapsedSec / TABATA_CYCLE_SEC);
  const currentRound = Math.min(totalRounds, cycleIndex + 1);
  const secInCycle = elapsedSec % TABATA_CYCLE_SEC;
  const cycleStartSec = cycleIndex * TABATA_CYCLE_SEC;
  const workEndSec = Math.min(totalDurationSec, cycleStartSec + TABATA_WORK_SEC);
  const restStartSec = cycleStartSec + TABATA_WORK_SEC;
  const restEndSec = Math.min(totalDurationSec, cycleStartSec + TABATA_CYCLE_SEC);

  if (secInCycle < TABATA_WORK_SEC) {
    const phaseDurationSec = Math.max(1, workEndSec - cycleStartSec);
    const phaseRemainingSec = Math.max(1, workEndSec - elapsedSec);
    const phaseElapsedSec = elapsedSec - cycleStartSec;
    return {
      phase: 'work',
      phaseRemainingSec,
      phaseDurationSec,
      phaseProgressPct: Math.min(100, Math.round((phaseElapsedSec / phaseDurationSec) * 100)),
      currentRound,
      totalRounds,
      totalDurationSec,
      elapsedSec,
      isPartialFinalRound,
      isCompleted: false
    };
  }

  const phaseDurationSec = Math.max(1, restEndSec - restStartSec);
  const phaseRemainingSec = Math.max(1, restEndSec - elapsedSec);
  const phaseElapsedSec = elapsedSec - restStartSec;

  return {
    phase: 'rest',
    phaseRemainingSec,
    phaseDurationSec,
    phaseProgressPct: Math.min(100, Math.round((phaseElapsedSec / phaseDurationSec) * 100)),
    currentRound,
    totalRounds,
    totalDurationSec,
    elapsedSec,
    isPartialFinalRound,
    isCompleted: false
  };
}

export function computeTabataSnapshot(
  metcon: Pick<MetconResultLog, 'timeCapSec' | 'targetRounds'>,
  rawElapsedSec: number
): TabataSnapshot {
  const timing = resolveTabataTimingForRuntime(metcon);
  if (!timing.ok) {
    throw new Error(timing.error);
  }
  const snap = tryComputeTabataSnapshot(metcon, rawElapsedSec);
  if (!snap) {
    throw new Error('Configurazione Tabata non valida.');
  }
  return snap;
}

/**
 * Single source of truth for effective time cap / total duration across all Metcon formats:
 * - `emom`: derived via `resolveEmomTimingForRuntime` (`undefined` if invalid)
 * - `tabata`: derived via `resolveTabataTimingForRuntime` (`undefined` if invalid)
 * - `free`: always `undefined`
 * - `for_time`: optional positive `timeCapSec` (`undefined` when absent; no 600s default)
 * - `rounds_cap`: positive `timeCapSec` or compatible legacy window fallback (`600s`)
 * - `amrap`: positive `timeCapSec` or legacy default (`480s`)
 */
export function resolveMetconTimeCapSec(
  metcon: Pick<
    MetconResultLog,
    | 'type'
    | 'timeCapSec'
    | 'targetRounds'
    | 'movements'
    | 'emomIntervalSec'
    | 'emomMode'
    | 'intervalSequence'
  >
): number | undefined {
  if (metcon.type === 'emom') {
    const timing = resolveEmomTimingForRuntime(metcon);
    return timing.ok ? timing.value.totalDurationSec : undefined;
  }
  if (metcon.type === 'tabata') {
    return getTabataTotalDurationSec(metcon);
  }
  if (metcon.type === 'interval') {
    if (!metcon.intervalSequence) return undefined;
    const planRes = buildIntervalExecutionPlan(metcon.intervalSequence);
    if (!planRes.ok) return undefined;
    return planRes.value.durationSummary.prescribedDurationSec ?? undefined;
  }
  if (metcon.type === 'free') {
    return undefined;
  }
  const hasValidTimeCap =
    typeof metcon.timeCapSec === 'number' &&
    Number.isFinite(metcon.timeCapSec) &&
    metcon.timeCapSec > 0;
  if (metcon.type === 'for_time') {
    return hasValidTimeCap ? metcon.timeCapSec : undefined;
  }
  if (metcon.type === 'rounds_cap') {
    return hasValidTimeCap ? metcon.timeCapSec : ROUNDS_CAP_DEFAULT_WINDOW_SEC;
  }
  if (metcon.type === 'amrap') {
    return hasValidTimeCap ? metcon.timeCapSec : AMRAP_DEFAULT_DURATION_SEC;
  }
  return hasValidTimeCap ? metcon.timeCapSec : undefined;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function formatNumberCompact(n: number): string {
  return Number.isInteger(n) ? String(n) : String(n).replace(/\.0+$/, '');
}

/**
 * Formats movement prescription without duplicating weight, calories, or distance
 * when already encoded inside `repsOrDist` (e.g. "12 rip (35 kg)", "15 calorie", "1600 m").
 */
export function formatMetconMovementMeta(
  mov: Pick<MetconMovementItem, 'repsOrDist' | 'weightKg' | 'caloriesKcal' | 'distanceMeters'>,
  options?: { separator?: string; calorieUnit?: 'cal' | 'kcal' }
): string {
  const sep = options?.separator ?? ' · ';
  const calorieUnit = options?.calorieUnit ?? 'cal';
  const base = (mov.repsOrDist || '').trim();
  const extras: string[] = [];

  if (mov.weightKg && mov.weightKg > 0) {
    const weightStr = formatNumberCompact(mov.weightKg);
    const hasWeightInBase =
      new RegExp(`\\b${escapeRegExp(weightStr)}(?:\\s*/\\s*\\d+(?:[.,]\\d+)?)?\\s*kg\\b`, 'i').test(base) ||
      (/\bkg\b/i.test(base) && base.includes(weightStr));
    if (!hasWeightInBase) {
      extras.push(`${weightStr} kg`);
    }
  }

  if (mov.caloriesKcal && mov.caloriesKcal > 0) {
    const calStr = formatNumberCompact(mov.caloriesKcal);
    const hasCalInBase =
      new RegExp(`\\b${escapeRegExp(calStr)}\\s*(?:k?cal|calorie)\\b`, 'i').test(base) ||
      (/\b(?:k?cal|calorie)\b/i.test(base) && base.includes(calStr));
    if (!hasCalInBase) {
      extras.push(`${calStr} ${calorieUnit}`);
    }
  }

  if (mov.distanceMeters && mov.distanceMeters > 0) {
    const distStr = formatNumberCompact(mov.distanceMeters);
    const kmStr = formatNumberCompact(Number((mov.distanceMeters / 1000).toFixed(2)));
    const hasDistInBase =
      new RegExp(`\\b${escapeRegExp(distStr)}\\s*(?:m|mt|metr[io]?)\\b`, 'i').test(base) ||
      (mov.distanceMeters >= 1000 &&
        new RegExp(`\\b${escapeRegExp(kmStr).replace('.', '[.,]')}\\s*km\\b`, 'i').test(base)) ||
      (/\b(?:m|mt|metr[io]?|km)\b/i.test(base) && base.includes(distStr));
    if (!hasDistInBase) {
      extras.push(`${distStr} m`);
    }
  }

  if (!base) return extras.join(sep);
  if (extras.length === 0) return base;
  return `${base}${sep}${extras.join(sep)}`;
}

/**
 * Keeps parenthesized single-weight notation in `repsOrDist` (e.g. "12 rip (35 kg)")
 * synchronized when `weightKg` is edited explicitly, without altering complex strings.
 */
export function syncMovementWeightInRepsText(
  movement: MetconMovementItem,
  nextWeightKg: number | undefined
): string {
  const currentText = movement.repsOrDist || '';
  const prevWeight = movement.weightKg;
  if (!prevWeight || prevWeight <= 0) return currentText;

  const prevWeightStr = escapeRegExp(formatNumberCompact(prevWeight));
  const singleWeightParenRegex = new RegExp(`\\s*\\(${prevWeightStr}\\s*kg\\)`, 'i');
  if (!singleWeightParenRegex.test(currentText)) return currentText;

  if (nextWeightKg && nextWeightKg > 0) {
    return currentText.replace(
      singleWeightParenRegex,
      ` (${formatNumberCompact(nextWeightKg)} kg)`
    );
  }
  return currentText.replace(singleWeightParenRegex, '').trim();
}

/**
 * Parses an explicit duration in seconds from a movement's `repsOrDist` label
 * (e.g. "30 sec", "30s", "45 secondi"). Returns null if missing or non-positive.
 */
export function parsePrescribedSecondsValue(repsOrDist?: string): number | null {
  if (typeof repsOrDist !== 'string') return null;
  const match = /^\s*(\d+(?:[.,]\d+)?)\s*(?:s|sec|secondi)\s*$/i.exec(repsOrDist);
  if (!match) return null;
  const parsed = Number(match[1].replace(',', '.'));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

/**
 * Evaluates explicit EMOM temporal feasibility separating:
 * 1. `intervalSec`: total duration of each interval
 * 2. `availableWorkWindowSec`: `intervalSec` (alternating_station) or `intervalSec / movementsCount` (all_movements)
 * 3. `occupiedWorkSec`: known ONLY when `prescriptionUnit === 'secondi'`, strictly `null` otherwise
 * 4. `residualRestSec`: `availableWorkWindowSec - occupiedWorkSec` when known and <= window (`0` on exact fit,
 *    strictly `null` when unknown or exceeded with violation).
 * Never coerces missing durations (`ripetizioni`, `calorie`, `metri`) into `0` and never invents
 * arbitrary minimum rest percentages or rep-speed estimates.
 */
export function evaluateEmomTemporalFeasibility(params: {
  movements: ReadonlyArray<
    Pick<
      MetconMovementItem,
      'variantId' | 'name' | 'repsOrDist' | 'prescriptionUnit' | 'durationSec'
    >
  >;
  targetRounds: number;
  emomIntervalSec?: number;
  emomMode?: MetconEmomMode;
}): EmomTemporalFeasibilityReport {
  const safeMovements = Array.isArray(params.movements) ? params.movements : [];
  const timingRes = tryComputeEmomTiming({
    movementsCount: safeMovements.length,
    targetRounds: params.targetRounds,
    emomIntervalSec: params.emomIntervalSec,
    emomMode: params.emomMode
  });

  if (!timingRes.ok) {
    const effectiveFallbackMode: MetconEmomMode =
      params.emomMode === 'all_movements' ? 'all_movements' : 'alternating_station';
    const rawInterval =
      typeof params.emomIntervalSec === 'number' &&
      Number.isFinite(params.emomIntervalSec) &&
      params.emomIntervalSec > 0
        ? params.emomIntervalSec
        : EMOM_DEFAULT_INTERVAL_SEC;
    return {
      protocolType: 'emom',
      status: 'not_evaluable',
      emomMode: effectiveFallbackMode,
      isModeLegacyFallback: params.emomMode === undefined,
      intervalSec: rawInterval,
      movementsCount: safeMovements.length,
      targetRounds: Number.isFinite(params.targetRounds) ? params.targetRounds : 0,
      totalIntervals: 0,
      totalDurationSec: 0,
      availableWorkWindowSecPerMovement: 0,
      intervalAvailableWorkWindowSec: rawInterval,
      intervalOccupiedWorkSec: null,
      intervalResidualRestSec: null,
      knownOccupiedWorkSecSum: null,
      movements: Object.freeze([]),
      verifiedMovements: Object.freeze([]),
      missingTimeMovements: Object.freeze(safeMovements.map(m => m.variantId || m.name)),
      temporalViolations: Object.freeze([timingRes.error]),
      missingData: Object.freeze([timingRes.error]),
      hasHardViolations: true,
      isCertifiedFeasible: false,
      rationale: Object.freeze([
        `Valutazione temporale EMOM impossibile: ${timingRes.error}`
      ])
    };
  }

  const timing = timingRes.value;
  const intervalSec = timing.intervalSec;
  const availableWorkWindowSecPerMovement =
    timing.effectiveMode === 'alternating_station'
      ? intervalSec
      : intervalSec / safeMovements.length;

  const evaluatedMovements: EmomMovementTemporalEvaluation[] = [];
  const verifiedMovements: string[] = [];
  const missingTimeMovements: string[] = [];
  const temporalViolations: string[] = [];
  const missingData: string[] = [];

  let knownSecondsCount = 0;
  let knownSecondsSum = 0;

  for (let i = 0; i < safeMovements.length; i++) {
    const mov = safeMovements[i];
    const movId = mov?.variantId || mov?.name || `mov_${i}`;
    const movName = mov?.name || movId;
    const unit = mov?.prescriptionUnit ?? null;

    if (unit === 'secondi') {
      const hasDurationSec = mov.durationSec !== undefined;
      const validDurationSec =
        hasDurationSec &&
        typeof mov.durationSec === 'number' &&
        Number.isFinite(mov.durationSec) &&
        mov.durationSec > 0
          ? mov.durationSec
          : null;
      const parsedSec = parsePrescribedSecondsValue(mov.repsOrDist);

      if (hasDurationSec && validDurationSec === null) {
        const msg = `${movName}: durationSec non valido (${String(mov.durationSec)}).`;
        missingTimeMovements.push(movId);
        missingData.push(msg);
        temporalViolations.push(msg);
        evaluatedMovements.push({
          index: i,
          variantId: movId,
          name: movName,
          prescriptionUnit: unit,
          intervalSec,
          availableWorkWindowSec: availableWorkWindowSecPerMovement,
          occupiedWorkSec: null,
          residualRestSec: null,
          isWithinWindow: null,
          exceededBySec: null,
          evaluability: 'not_evaluable',
          note: 'durationSec presente ma non valido: tempo occupato e recupero residuo non valutabili.'
        });
        continue;
      }

      if (
        validDurationSec !== null &&
        parsedSec !== null &&
        Math.abs(validDurationSec - parsedSec) > 1e-6
      ) {
        const msg = `${movName}: conflitto tra durationSec (${validDurationSec}s) e repsOrDist ("${String(mov.repsOrDist)}", ${parsedSec}s).`;
        missingTimeMovements.push(movId);
        missingData.push(msg);
        temporalViolations.push(msg);
        evaluatedMovements.push({
          index: i,
          variantId: movId,
          name: movName,
          prescriptionUnit: unit,
          intervalSec,
          availableWorkWindowSec: availableWorkWindowSecPerMovement,
          occupiedWorkSec: null,
          residualRestSec: null,
          isWithinWindow: null,
          exceededBySec: null,
          evaluability: 'not_evaluable',
          note: 'Conflitto esplicito tra durationSec e repsOrDist: tempo occupato e recupero residuo non determinabili.'
        });
        continue;
      }

      const effectiveSec = validDurationSec ?? parsedSec;
      if (effectiveSec === null) {
        missingTimeMovements.push(movId);
        missingData.push(
          `${movName}: durata in secondi non interpretabile ("${String(mov.repsOrDist)}").`
        );
        evaluatedMovements.push({
          index: i,
          variantId: movId,
          name: movName,
          prescriptionUnit: unit,
          intervalSec,
          availableWorkWindowSec: availableWorkWindowSecPerMovement,
          occupiedWorkSec: null,
          residualRestSec: null,
          isWithinWindow: null,
          exceededBySec: null,
          evaluability: 'not_evaluable',
          note: 'Durata in secondi assente o non valida: tempo occupato e recupero residuo non valutabili.'
        });
        continue;
      }

      knownSecondsCount++;
      knownSecondsSum += effectiveSec;
      verifiedMovements.push(movId);

      const rawDiff = availableWorkWindowSecPerMovement - effectiveSec;
      if (rawDiff >= 0) {
        evaluatedMovements.push({
          index: i,
          variantId: movId,
          name: movName,
          prescriptionUnit: unit,
          intervalSec,
          availableWorkWindowSec: availableWorkWindowSecPerMovement,
          occupiedWorkSec: effectiveSec,
          residualRestSec: rawDiff,
          isWithinWindow: true,
          exceededBySec: null,
          evaluability: 'evaluable',
          note:
            rawDiff === 0
              ? `Tempo occupato (${effectiveSec}s) pari alla finestra disponibile (${availableWorkWindowSecPerMovement}s): recupero residuo esplicito 0s.`
              : `Tempo occupato ${effectiveSec}s su ${availableWorkWindowSecPerMovement}s disponibili (recupero residuo ${rawDiff}s).`
        });
      } else {
        const excess = Math.abs(rawDiff);
        temporalViolations.push(
          `Movimento[${i}] (${movName}): durata prescritta (${effectiveSec}s) superiore al tempo disponibile (${availableWorkWindowSecPerMovement}s, eccedenza ${excess}s).`
        );
        evaluatedMovements.push({
          index: i,
          variantId: movId,
          name: movName,
          prescriptionUnit: unit,
          intervalSec,
          availableWorkWindowSec: availableWorkWindowSecPerMovement,
          occupiedWorkSec: effectiveSec,
          residualRestSec: null,
          isWithinWindow: false,
          exceededBySec: excess,
          evaluability: 'evaluable',
          note: `Violazione temporale: ${effectiveSec}s supera la finestra disponibile (${availableWorkWindowSecPerMovement}s) di ${excess}s; recupero residuo impossibile.`
        });
      }
    } else {
      missingTimeMovements.push(movId);
      const unitDesc = unit ?? 'unità non specificata';
      if (mov.durationSec !== undefined) {
        const msg = `${movName}: durationSec (${String(mov.durationSec)}) non coerente con prescrizione in ${unitDesc}.`;
        temporalViolations.push(msg);
        missingData.push(msg);
      } else {
        missingData.push(
          `${movName}: prescrizione in ${unitDesc} priva di durata esplicita in secondi (tempo occupato e recupero residuo non determinabili).`
        );
      }
      evaluatedMovements.push({
        index: i,
        variantId: movId,
        name: movName,
        prescriptionUnit: unit,
        intervalSec,
        availableWorkWindowSec: availableWorkWindowSecPerMovement,
        occupiedWorkSec: null,
        residualRestSec: null,
        isWithinWindow: null,
        exceededBySec: null,
        evaluability: 'not_evaluable',
        note: `Prescrizione in ${unitDesc}: nessuna stima temporale inventata (occupiedWorkSec = null, residualRestSec = null).`
      });
    }
  }

  const knownOccupiedWorkSecSum = knownSecondsCount > 0 ? knownSecondsSum : null;
  let intervalOccupiedWorkSec: number | null = null;
  let intervalResidualRestSec: number | null = null;

  if (timing.effectiveMode === 'all_movements') {
    if (knownOccupiedWorkSecSum !== null && knownOccupiedWorkSecSum > intervalSec) {
      const intervalExcess = knownOccupiedWorkSecSum - intervalSec;
      temporalViolations.push(
        `Somma dei tempi noti in all_movements (${knownOccupiedWorkSecSum}s) superiore alla durata dell'intervallo (${intervalSec}s, eccedenza ${intervalExcess}s).`
      );
    }
    if (
      knownSecondsCount === safeMovements.length &&
      knownOccupiedWorkSecSum !== null &&
      knownOccupiedWorkSecSum <= intervalSec
    ) {
      intervalOccupiedWorkSec = knownOccupiedWorkSecSum;
      intervalResidualRestSec = intervalSec - knownOccupiedWorkSecSum;
    }
  } else if (safeMovements.length === 1 && evaluatedMovements[0]?.occupiedWorkSec !== null) {
    intervalOccupiedWorkSec = evaluatedMovements[0].occupiedWorkSec;
    intervalResidualRestSec = evaluatedMovements[0].residualRestSec;
  }

  let status: MetconTemporalFeasibilityStatus;
  if (knownSecondsCount === 0) {
    status = 'not_evaluable';
  } else if (knownSecondsCount === safeMovements.length) {
    status = 'evaluable';
  } else {
    status = 'partially_evaluable';
  }

  const hasHardViolations = temporalViolations.length > 0;
  const isCertifiedFeasible = status === 'evaluable' && !hasHardViolations;

  const rationale: string[] = [
    `Griglia EMOM ${timing.effectiveMode}: ${timing.totalIntervals} intervalli da ${intervalSec}s (durata totale ${timing.totalDurationSec}s, finestra per movimento ${availableWorkWindowSecPerMovement}s).`
  ];
  if (status === 'evaluable' && !hasHardViolations) {
    rationale.push(
      'Tutti i movimenti hanno durata esplicita in secondi entro la rispettiva finestra: fattibilità temporale verificata.'
    );
  } else if (status === 'partially_evaluable') {
    rationale.push(
      `Valutazione parziale (${knownSecondsCount}/${safeMovements.length} movimenti con durata in secondi): i movimenti in ripetizioni/calorie/metri restano non valutabili.`
    );
  } else if (status === 'not_evaluable') {
    rationale.push(
      'Nessun movimento prescritto in secondi: tempo di lavoro occupato e recupero residuo sono esplicitamente non valutabili (null).'
    );
  }
  if (hasHardViolations) {
    rationale.push(
      `Rilevate ${temporalViolations.length} violazioni temporali rispetto alla finestra disponibile.`
    );
  }

  return {
    protocolType: 'emom',
    status,
    emomMode: timing.effectiveMode,
    isModeLegacyFallback: timing.isModeLegacyFallback,
    intervalSec,
    movementsCount: safeMovements.length,
    targetRounds: timing.targetRounds,
    totalIntervals: timing.totalIntervals,
    totalDurationSec: timing.totalDurationSec,
    availableWorkWindowSecPerMovement,
    intervalAvailableWorkWindowSec: intervalSec,
    intervalOccupiedWorkSec,
    intervalResidualRestSec,
    knownOccupiedWorkSecSum,
    movements: Object.freeze(evaluatedMovements),
    verifiedMovements: Object.freeze(verifiedMovements),
    missingTimeMovements: Object.freeze(missingTimeMovements),
    temporalViolations: Object.freeze(temporalViolations),
    missingData: Object.freeze(missingData),
    hasHardViolations,
    isCertifiedFeasible,
    rationale: Object.freeze(rationale)
  };
}

/**
 * Evaluates conservative temporal feasibility for continuous protocols (`amrap`, `for_time`).
 * In absence of verified per-movement execution & transition durations, completion time and
 * pacing remain explicitly `not_evaluable` (`isCertifiedFeasible: false`), distinguishing the
 * maximum `timeCapSec` / work window from actual completion time.
 */
export function evaluateContinuousTemporalFeasibility(params: {
  type: 'amrap' | 'for_time';
  durationMin: number;
  timeCapSec: number;
  targetRounds?: number;
  movements: ReadonlyArray<
    Pick<
      MetconMovementItem,
      'variantId' | 'name' | 'repsOrDist' | 'prescriptionUnit' | 'durationSec'
    >
  >;
}): ContinuousTemporalFeasibilityReport {
  const safeMovements = Array.isArray(params.movements) ? params.movements : [];
  const missingData: string[] = [];

  for (let i = 0; i < safeMovements.length; i++) {
    const mov = safeMovements[i];
    const movName = mov?.name || mov?.variantId || `mov_${i}`;
    if (mov?.prescriptionUnit !== 'secondi') {
      const unitDesc = mov?.prescriptionUnit ?? 'unità non specificata';
      if (mov?.durationSec !== undefined) {
        missingData.push(
          `${movName}: durationSec (${String(mov.durationSec)}) non coerente con prescrizione in ${unitDesc}.`
        );
      } else {
        missingData.push(
          `${movName}: prescrizione in ${unitDesc} senza durata esplicita di esecuzione o transizione.`
        );
      }
    } else if (mov?.durationSec !== undefined) {
      const validDurationSec =
        typeof mov.durationSec === 'number' &&
        Number.isFinite(mov.durationSec) &&
        mov.durationSec > 0
          ? mov.durationSec
          : null;
      const parsedSec = parsePrescribedSecondsValue(mov.repsOrDist);
      if (validDurationSec === null) {
        missingData.push(
          `${movName}: durationSec non valido (${String(mov.durationSec)}).`
        );
      } else if (parsedSec !== null && Math.abs(validDurationSec - parsedSec) > 1e-6) {
        missingData.push(
          `${movName}: conflitto tra durationSec (${validDurationSec}s) e repsOrDist ("${String(mov.repsOrDist)}", ${parsedSec}s).`
        );
      }
    }
  }
  if (params.type === 'for_time') {
    missingData.push(
      'Tempo di completamento complessivo e pause spontanee tra i giri non noti in assenza di telemetria: il timeCapSec indica solo il limite massimo.'
    );
  } else {
    missingData.push(
      'Durata effettiva per giro non nota a priori: la durata AMRAP definisce la finestra di lavoro continua, non il ritmo per giro.'
    );
  }

  return {
    protocolType: params.type,
    status: 'not_evaluable',
    durationMin: params.durationMin,
    timeCapSec: params.timeCapSec,
    ...(params.targetRounds !== undefined ? { targetRounds: params.targetRounds } : {}),
    temporalViolations: Object.freeze([]),
    missingData: Object.freeze(missingData),
    hasHardViolations: false,
    isCertifiedFeasible: false,
    rationale: Object.freeze([
      params.type === 'amrap'
        ? `Protocollo continuo AMRAP (${params.durationMin}', cap ${params.timeCapSec}s): durata definisce la finestra continua; completamento per giro non valutabile senza tempi esecutivi.`
        : `Protocollo continuo For Time (${params.targetRounds ?? 0} giri, cap max ${params.timeCapSec}s): volume prescritto fisso, cap solo limite massimo, tempo di completamento non valutabile.`
    ])
  };
}

export function getMetconProtocolFamily(
  format: MetconProtocolType
): MetconProtocolFamily {
  return format === 'emom' || format === 'tabata' || format === 'interval'
    ? 'structured_interval'
    : 'continuous';
}

export function evaluateWorkRestCharacterFormatCoherence(
  workRestCharacter: ConditioningProfileWorkRestCharacter,
  format: 'amrap' | 'for_time' | 'emom' | 'interval'
): {
  readonly compatibility: MetconProtocolWorkRestCompatibility;
  readonly satisfiesWorkRestCharacter: boolean;
  readonly engineCapabilityLimit: string | null;
  readonly explanation: string;
} {
  if (format === 'interval') {
    return {
      compatibility: 'partial_approximation',
      satisfiesWorkRestCharacter: false,
      engineCapabilityLimit: null,
      explanation: `Il formato INTERVAL struttura stazioni e recuperi espliciti, ma la coerenza rispetto al carattere "${workRestCharacter}" non è certificabile dal solo tipo di formato senza la sequenza concreta e regole W:R approvate.`
    };
  }

  switch (workRestCharacter) {
    case 'continuous_sustainable':
      if (format === 'amrap') {
        return {
          compatibility: 'aligned',
          satisfiesWorkRestCharacter: true,
          engineCapabilityLimit: null,
          explanation:
            'AMRAP supporta lavoro continuo e pacing sostenibile (continuous_sustainable).'
        };
      }
      if (format === 'emom') {
        return {
          compatibility: 'aligned',
          satisfiesWorkRestCharacter: true,
          engineCapabilityLimit: null,
          explanation:
            'EMOM consente cadenza regolare e sostenibile tra stazioni/intervalli (continuous_sustainable).'
        };
      }
      return {
        compatibility: 'soft_mismatch',
        satisfiesWorkRestCharacter: false,
        engineCapabilityLimit: null,
        explanation:
          'For Time orienta al completamento rapido del task rispetto al carattere continuo sostenibile (continuous_sustainable).'
      };

    case 'high_density_minimal_rest':
      if (format === 'for_time' || format === 'amrap') {
        return {
          compatibility: 'aligned',
          satisfiesWorkRestCharacter: true,
          engineCapabilityLimit: null,
          explanation: `${format === 'for_time' ? 'For Time' : 'AMRAP'} sostiene lavoro denso e continuo con pause ridotte (high_density_minimal_rest).`
        };
      }
      return {
        compatibility: 'soft_mismatch',
        satisfiesWorkRestCharacter: false,
        engineCapabilityLimit: null,
        explanation:
          'EMOM scandisce intervalli fissi che possono introdurre recuperi non controllati rispetto al target di densità continua (high_density_minimal_rest).'
      };

    case 'volume_controlled_transitions':
      if (format === 'emom') {
        return {
          compatibility: 'aligned',
          satisfiesWorkRestCharacter: true,
          engineCapabilityLimit: null,
          explanation:
            'EMOM struttura transizioni ordinate e controllo del volume per intervallo (volume_controlled_transitions).'
        };
      }
      return {
        compatibility: 'soft_mismatch',
        satisfiesWorkRestCharacter: false,
        engineCapabilityLimit: null,
        explanation: `Il formato continuo ${format === 'for_time' ? 'For Time' : 'AMRAP'} non scandisce transizioni o pause strutturate per volume_controlled_transitions.`
      };

    case 'controlled_low_impact_steady':
      if (format === 'emom' || format === 'amrap') {
        return {
          compatibility: 'aligned',
          satisfiesWorkRestCharacter: true,
          engineCapabilityLimit: null,
          explanation: `${format === 'emom' ? 'EMOM' : 'AMRAP'} permette gestione regolare e controllata a basso impatto (controlled_low_impact_steady).`
        };
      }
      return {
        compatibility: 'soft_mismatch',
        satisfiesWorkRestCharacter: false,
        engineCapabilityLimit: null,
        explanation:
          'For Time introduce pressione temporale al completamento poco allineata a un pacing steady controllato (controlled_low_impact_steady).'
      };

    case 'short_burst_high_rest':
      if (format === 'emom') {
        return {
          compatibility: 'partial_approximation',
          satisfiesWorkRestCharacter: false,
          engineCapabilityLimit:
            'Il motore corrente non implementa ancora un protocollo intervallato dedicato workSec/restSec ad ampio recupero (né Tabata 20"/10" è alattacido): EMOM è la sola approssimazione intervallata disponibile ma non certifica recuperi alattacidi.',
          explanation:
            'EMOM fornisce intervalli strutturati per power_sprint (short_burst_high_rest), ma senza protocollo work/rest dedicato e senza durate esplicite per ogni movimento non garantisce recuperi ad ampio respiro.'
        };
      }
      return {
        compatibility: 'incompatible',
        satisfiesWorkRestCharacter: false,
        engineCapabilityLimit:
          'Il motore corrente non dispone di un protocollo intervallato workSec/restSec per sforzi brevi ad ampio recupero (short_burst_high_rest): un formato continuo non soddisfa lo stimolo esplosivo alattacido.',
        explanation: `Incompatibilità strutturale: il profilo power_sprint richiede sforzi brevi ad ampio recupero (short_burst_high_rest), mentre il formato continuo ${format === 'amrap' ? 'AMRAP' : 'For Time'} non prevede pause strutturate né recuperi ampi.`
      };
  }
}

export function evaluateProtocolProfileCoherence(params: {
  profile: ConditioningProfileRuleSet | null;
  format: 'amrap' | 'for_time' | 'emom' | 'interval';
  temporalFeasibility?: MetconTemporalFeasibilityReport;
  preferredUnsupportedFormats?: readonly MetconEngineSupportedProfileFormat[];
}): MetconProtocolProfileCoherenceReport | undefined {
  const { profile, format, temporalFeasibility, preferredUnsupportedFormats = [] } = params;
  if (!profile) return undefined;

  const evalRes = evaluateWorkRestCharacterFormatCoherence(profile.workRestCharacter, format);
  const protocolFamily = getMetconProtocolFamily(format);
  const isPreferredSupportedFormat =
    format !== 'interval' && profile.preferredFormats.includes(format);
  const rationale: string[] = [evalRes.explanation];

  if (preferredUnsupportedFormats.length > 0) {
    rationale.push(
      `Formati preferiti dal profilo non generabili dal motore corrente: ${preferredUnsupportedFormats.join(', ')}.`
    );
  }

  if (
    temporalFeasibility?.protocolType === 'emom' &&
    temporalFeasibility.hasHardViolations
  ) {
    const violationCount = temporalFeasibility.temporalViolations.length;
    rationale.push(
      `Violazioni temporali EMOM hard rilevate (${violationCount}): la fattibilità temporale non è certificata (status "${temporalFeasibility.status}", isCertifiedFeasible = false).`
    );
  }

  if (
    profile.workRestCharacter === 'short_burst_high_rest' &&
    format === 'emom' &&
    temporalFeasibility?.protocolType === 'emom' &&
    temporalFeasibility.status !== 'evaluable'
  ) {
    rationale.push(
      `Fattibilità temporale EMOM "${temporalFeasibility.status}": il recupero residuo effettivo non è noto per tutti i movimenti.`
    );
  }

  if (!isPreferredSupportedFormat) {
    rationale.push(
      `Formato selezionato (${format}) fuori dai formati preferiti del profilo "${profile.id}".`
    );
  }

  return {
    profileId: profile.id,
    workRestCharacter: profile.workRestCharacter,
    selectedFormat: format,
    protocolFamily,
    compatibility: evalRes.compatibility,
    satisfiesWorkRestCharacter: evalRes.satisfiesWorkRestCharacter,
    isPreferredSupportedFormat,
    excludedUnsupportedPreferredFormats: Object.freeze([...preferredUnsupportedFormats]),
    engineCapabilityLimit: evalRes.engineCapabilityLimit,
    summary: evalRes.explanation,
    rationale: Object.freeze(rationale)
  };
}

export interface StopwatchUpSnapshotInput {
  readonly protocolKind: 'for_time' | 'rounds_for_time';
  readonly elapsedSec: number;
  readonly timeCapSec?: number;
  readonly targetRounds?: number;
  readonly roundsCompleted?: number;
}

export interface StopwatchUpSnapshot {
  readonly protocolKind: 'for_time' | 'rounds_for_time';
  readonly timerStrategy: 'stopwatch_up';
  readonly elapsedSec: number;
  readonly timeCapSec?: number;
  readonly remainingCapSec?: number;
  readonly isTargetReached: boolean;
  readonly isCapReached: boolean;
  readonly timerOutcome: Exclude<MetconTimerOutcome, 'interrupted'>;
  readonly finishedBeforeCap?: boolean;
}

export type StopwatchUpSnapshotResult =
  | { readonly ok: true; readonly value: StopwatchUpSnapshot }
  | { readonly ok: false; readonly error: string };

/**
 * Pure shared stopwatch_up helper for task-based protocols (`for_time`, `rounds_for_time`).
 * Preserves autonomous protocol identity while deriving timer strategy from the
 * canonical domain contract (`getDefaultTimerStrategyForProtocol`).
 */
export function computeStopwatchUpSnapshot(
  input: StopwatchUpSnapshotInput
): StopwatchUpSnapshotResult {
  const { protocolKind, elapsedSec, timeCapSec, targetRounds, roundsCompleted } = input;

  if (protocolKind !== 'for_time' && protocolKind !== 'rounds_for_time') {
    return {
      ok: false,
      error: `Strategia stopwatch_up non supportata per il protocollo "${String(protocolKind)}".`
    };
  }

  const timerStrategy = getDefaultTimerStrategyForProtocol(protocolKind);
  if (timerStrategy !== 'stopwatch_up') {
    return {
      ok: false,
      error: `Strategia timer inattesa per "${protocolKind}": "${timerStrategy}".`
    };
  }

  if (typeof elapsedSec !== 'number' || !Number.isFinite(elapsedSec) || elapsedSec < 0) {
    return {
      ok: false,
      error: 'Il tempo trascorso (elapsedSec) deve essere un numero finito >= 0.'
    };
  }

  if (
    timeCapSec !== undefined &&
    (typeof timeCapSec !== 'number' || !Number.isFinite(timeCapSec) || timeCapSec <= 0)
  ) {
    return {
      ok: false,
      error: 'Il Time Cap (timeCapSec) deve essere un numero finito > 0.'
    };
  }

  if (
    targetRounds !== undefined &&
    (typeof targetRounds !== 'number' || !Number.isSafeInteger(targetRounds) || targetRounds < 1)
  ) {
    return {
      ok: false,
      error: 'Il numero di giri target (targetRounds) deve essere un intero positivo (>= 1).'
    };
  }

  if (
    roundsCompleted !== undefined &&
    (typeof roundsCompleted !== 'number' || !Number.isSafeInteger(roundsCompleted) || roundsCompleted < 0)
  ) {
    return {
      ok: false,
      error: 'Il numero di giri completati (roundsCompleted) deve essere un intero >= 0.'
    };
  }

  const safeElapsedSec = Math.floor(elapsedSec);
  const isTargetReached =
    targetRounds !== undefined &&
    roundsCompleted !== undefined &&
    roundsCompleted >= targetRounds;
  const isCapReached = timeCapSec !== undefined && safeElapsedSec >= timeCapSec;
  const remainingCapSec =
    timeCapSec !== undefined ? Math.max(0, timeCapSec - safeElapsedSec) : undefined;

  let timerOutcome: Exclude<MetconTimerOutcome, 'interrupted'>;
  let finishedBeforeCap: boolean | undefined;

  if (isCapReached) {
    timerOutcome = 'time_cap_reached';
    finishedBeforeCap = false;
  } else if (isTargetReached) {
    timerOutcome = 'protocol_finished';
    finishedBeforeCap = true;
  } else if (safeElapsedSec > 0 || (roundsCompleted !== undefined && roundsCompleted > 0)) {
    timerOutcome = 'running';
  } else {
    timerOutcome = 'not_started';
  }

  return {
    ok: true,
    value: Object.freeze({
      protocolKind,
      timerStrategy: 'stopwatch_up',
      elapsedSec: safeElapsedSec,
      ...(timeCapSec !== undefined ? { timeCapSec } : {}),
      ...(remainingCapSec !== undefined ? { remainingCapSec } : {}),
      isTargetReached,
      isCapReached,
      timerOutcome,
      ...(finishedBeforeCap !== undefined ? { finishedBeforeCap } : {})
    })
  };
}
