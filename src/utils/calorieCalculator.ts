import {
  ActiveCardioBlockState,
  ActiveTimeInterval,
  ActivityExecutionStatus,
  CardioUserProfile,
  ExerciseCategory,
  ExerciseVariant,
  HeartRateSample,
  HeartRateSessionData,
  MetconMovementItem,
  MetconResultLog,
  WorkoutSessionLog
} from '../types/workout';
import {
  getTabataTotalDurationSec,
  resolveEmomTimingForRuntime,
  resolveMetconTimeCapSec,
  resolveTabataTimingForRuntime
} from './metconTiming';
import {
  getBodyweightBiomechanics,
  getStatureWorkFactor,
  isBodyweightExerciseName
} from './bodyweight';
import { classifyMetconMovementSemanticSnapshot } from './metconSemanticSnapshot';
import { resolveCompletionOutcome } from './metconDomainContracts';
import type { MetconCompletionRecord, MetconTimerOutcome } from '../types/metconDomain';
import {
  advanceIntervalStateByTimeWithElapsed,
  buildIntervalExecutionPlan,
  computeIntervalTimerOutcome,
  countCompletedIntervalStations,
  createInitialIntervalExecutionState,
  hasIntervalExecutionProgress,
} from './intervalEngine';
import {
  STORAGE_KEYS,
  StorageResult,
  safeGetStorageItem,
  safeSetJson
} from './storagePersistence';
import {
  MAX_VALID_SAMPLE_GAP_MS,
  isValidHeartRateBpm
} from './heartRateZones';

export interface CardioActivityOption {
  id: string;
  label: string;
  icon: string;
  tag: string;
  met: number;
}

export const CARDIO_ACTIVITY_OPTIONS: CardioActivityOption[] = [
  { id: 'vogatore', label: 'Vogatore', icon: '🚣', tag: 'Concept2 / WaterRower', met: 7.5 },
  { id: 'air_bike', label: 'Air Bike', icon: '🚴', tag: 'Assault / Echo Bike', met: 8.5 },
  { id: 'skierg', label: 'SkiErg', icon: '⛷️', tag: 'Concept2 Ski', met: 8.0 },
  { id: 'tapis_roulant', label: 'Tapis Roulant / Corsa', icon: '🏃', tag: 'Indoor & Pista', met: 8.5 },
  { id: 'cyclette', label: 'Cyclette / Spin Bike', icon: '🚲', tag: 'Indoor Cycling', met: 7.0 },
  { id: 'corda', label: 'Salto con la Corda', icon: '🪢', tag: 'Speed Rope', met: 10.0 },
  { id: 'ellittica', label: 'Ellittica', icon: '🚶', tag: 'Basso Impatto', met: 6.8 },
  { id: 'cardio_libero', label: 'Cardio Libero / Misto', icon: '⚡', tag: 'Bodyweight / Circuit', met: 7.5 }
];

export const ACTIVITY_MET_VALUES: Record<string, number> = {
  vogatore: 7.5,
  air_bike: 8.5,
  skierg: 8.0,
  tapis_roulant: 8.5,
  corsa: 9.2,
  cyclette: 7.0,
  corda: 10.0,
  ellittica: 6.8,
  cardio_libero: 7.5
};

export const DEFAULT_USER_PROFILE: CardioUserProfile = {
  gender: 'uomo',
  weightKg: 75,
  heightCm: 175,
  age: 30
};

export const BIOMETRICS_STORAGE_KEY = STORAGE_KEYS.USER_BIOMETRICS;

export function getSavedUserProfile(): CardioUserProfile {
  if (typeof window === 'undefined') return DEFAULT_USER_PROFILE;
  try {
    const readRes = safeGetStorageItem(BIOMETRICS_STORAGE_KEY);
    if (readRes.ok && readRes.value) {
      const parsed = JSON.parse(readRes.value);
      if (parsed && parsed.weightKg && parsed.gender) {
        return {
          gender: parsed.gender === 'donna' ? 'donna' : 'uomo',
          weightKg: Math.max(30, Math.min(250, Number(parsed.weightKg) || 75)),
          heightCm: Math.max(100, Math.min(250, Number(parsed.heightCm) || 175)),
          age: Math.max(12, Math.min(100, Number(parsed.age) || 30))
        };
      }
    }
  } catch (err) {
    console.warn('Error reading saved user profile:', err);
  }
  return DEFAULT_USER_PROFILE;
}

export function saveUserProfile(profile: CardioUserProfile): StorageResult<string> {
  if (typeof window === 'undefined') {
    return {
      ok: false,
      error: {
        code: 'STORAGE_UNAVAILABLE',
        key: BIOMETRICS_STORAGE_KEY,
        message: 'Ambiente browser non disponibile per salvare il profilo biometrico.'
      }
    };
  }
  const writeRes = safeSetJson(BIOMETRICS_STORAGE_KEY, profile);
  if (!writeRes.ok) {
    console.warn('Error saving user profile:', writeRes.error.message);
  }
  return writeRes;
}

/**
 * Basal Metabolic Rate in kcal/min using Mifflin-St Jeor equation.
 * Incorporates user's weight, height, age, and biological sex.
 */
export function calculateBmrPerMin(profile: CardioUserProfile): number {
  const bmrDaily =
    10 * profile.weightKg +
    6.25 * profile.heightCm -
    5 * profile.age +
    (profile.gender === 'donna' ? -161 : 5);
  return Math.max(0.65, bmrDaily / 1440);
}

/**
 * Keytel et al. (2005) heart-rate-based energy expenditure (kcal/min),
 * subtly calibrated by the user's height-adjusted BMR profile.
 */
export function calculateKeytelCalPerMin(bpm: number, profile: CardioUserProfile): number {
  const w = profile.weightKg;
  const a = profile.age;

  let rawCalPerMin = 0;
  if (profile.gender === 'donna') {
    rawCalPerMin = (-20.4022 + 0.4472 * bpm - 0.1263 * w + 0.074 * a) / 4.184;
  } else {
    rawCalPerMin = (-55.0969 + 0.6309 * bpm + 0.1988 * w + 0.2017 * a) / 4.184;
  }

  // Subtle height factor (+-4% max relative to 175cm reference)
  const heightFactor = 1 + Math.max(-0.04, Math.min(0.04, (profile.heightCm - 175) * 0.0015));
  const bmrPerMin = calculateBmrPerMin(profile);
  return Math.max(bmrPerMin * 1.25, rawCalPerMin * heightFactor);
}

/**
 * Calculates energy expenditure in calories (kcal) for a cardio workout session.
 * Uses Keytel et al. (2005) formula when heart rate (HR) is available,
 * otherwise uses MET x BMR/resting metabolic profile scaling.
 */
export function calculateCardioCalories(
  elapsedSeconds: number,
  currentOrAvgBpm: number | null | undefined,
  activityKey: string,
  userProfile?: CardioUserProfile
): number {
  if (elapsedSeconds <= 0) return 0;
  const profile = userProfile || getSavedUserProfile();
  const durationMin = elapsedSeconds / 60;

  if (isValidHeartRateBpm(currentOrAvgBpm)) {
    const calPerMin = calculateKeytelCalPerMin(currentOrAvgBpm, profile);
    return Math.max(1, Math.round(calPerMin * durationMin));
  }

  // Fallback to MET formula calibrated with user's BMR (weight, height, age, gender)
  const met = ACTIVITY_MET_VALUES[activityKey] || 7.5;
  const bmrPerMin = calculateBmrPerMin(profile);
  const standardWeightMetPerMin = (met * 3.5 * profile.weightKg) / 200;
  // Blend standard ACSM weight formula with Mifflin-St Jeor BMR*MET so height & age affect non-HR estimates too
  const calPerMin = standardWeightMetPerMin * 0.55 + met * bmrPerMin * 0.45;
  return Math.max(1, Math.round(calPerMin * durationMin));
}

export interface LiveHeartRateInput {
  isConnected?: boolean;
  isSimulated?: boolean;
  currentBpm?: number | null;
  avgBpm?: number;
  samples?: HeartRateSample[];
}

export interface WorkoutCalorieEstimate {
  totalKcal: number;
  strengthKcal: number;
  metconKcal: number;
  cardioKcal: number;
  hrMeasuredKcal: number;
  hrMonitoredSec: number;
  completedSetsCount: number;
  source: 'heart_rate' | 'hybrid' | 'exercises';
  avgBpmUsed?: number;
}

const getCategoryMet = (category: ExerciseCategory): number => {
  switch (category) {
    case 'cardio':
      return 8.0;
    case 'funzionale':
      return 6.8;
    case 'fondamentale':
      return 6.0;
    case 'metabolico':
      return 5.4;
    case 'braccia':
    case 'core':
    case 'accessorio':
    default:
      return 4.1;
  }
};

export function filterHeartRateSamplesToIntervals(
  samples: HeartRateSample[] | undefined,
  intervals: ActiveTimeInterval[] | undefined,
  referenceNowMs = Date.now()
): HeartRateSample[] {
  if (!Array.isArray(samples) || samples.length === 0) return [];
  const valid = samples.filter(
    s =>
      Boolean(s) &&
      s.isSimulated !== true &&
      Number.isFinite(s.timestamp) &&
      isValidHeartRateBpm(s.bpm)
  );
  if (!intervals || intervals.length === 0) return valid;
  return valid.filter(s =>
    intervals.some(iv => {
      const end = iv.endMs ?? referenceNowMs;
      return s.timestamp >= iv.startMs && s.timestamp <= end;
    })
  );
}

export function closeActiveIntervals(
  intervals: ActiveTimeInterval[] | undefined,
  endMs: number
): ActiveTimeInterval[] {
  if (!intervals || intervals.length === 0) return [];
  return intervals.map((iv, idx) =>
    idx === intervals.length - 1 && iv.endMs === undefined
      ? { ...iv, endMs: Math.max(iv.startMs, endMs) }
      : iv
  );
}

export function appendActiveInterval(
  intervals: ActiveTimeInterval[] | undefined,
  startMs: number
): ActiveTimeInterval[] {
  const closed = closeActiveIntervals(intervals, startMs);
  return [...closed, { startMs }];
}

export function finalizeLiveCardioIntervals(
  live: ActiveCardioBlockState,
  endMs = Date.now()
): ActiveCardioBlockState {
  if (!live.activeIntervals || live.activeIntervals.length === 0) {
    return live.startedAtMs
      ? { ...live, activeIntervals: [{ startMs: live.startedAtMs, endMs: Math.max(live.startedAtMs, endMs) }] }
      : live;
  }
  return {
    ...live,
    activeIntervals: closeActiveIntervals(live.activeIntervals, endMs)
  };
}

export function isLiveCardioTargetCompleted(live: ActiveCardioBlockState): boolean {
  if (live.status === 'completed') return true;
  if (live.mode === 'intervals' && live.intervals) {
    return (
      (live.currentRound || 1) >= live.intervals.rounds &&
      live.phase === 'rest' &&
      (live.phaseSecondsLeft ?? 1) <= 0
    );
  }
  return live.targetDurationSec > 0 && live.elapsedSec >= live.targetDurationSec;
}

export function getMetconEmomTotalDurationSec(metcon: MetconResultLog): number | undefined {
  const timing = resolveEmomTimingForRuntime(metcon);
  return timing.ok ? timing.value.totalDurationSec : undefined;
}

export function getEffectiveMetconTimeCapSec(metcon: MetconResultLog): number | undefined {
  return resolveMetconTimeCapSec(metcon);
}

export function resolveMetconElapsedSec(metcon: MetconResultLog, nowMs = Date.now()): number {
  const base = Math.max(0, Math.round(metcon.elapsedTimeSec || 0));
  if (!metcon.activeTimerStartedAt || !Number.isFinite(metcon.activeTimerStartedAt)) {
    return base;
  }
  if (metcon.type === 'emom' && !resolveEmomTimingForRuntime(metcon).ok) {
    return base;
  }
  if (metcon.type === 'tabata' && !resolveTabataTimingForRuntime(metcon).ok) {
    return base;
  }
  const deltaSec = Math.max(0, Math.floor((nowMs - metcon.activeTimerStartedAt) / 1000));
  const rawElapsed = base + deltaSec;
  if (metcon.type === 'interval') {
    if (!metcon.intervalSequence) return base;
    const planRes = buildIntervalExecutionPlan(metcon.intervalSequence);
    if (!planRes.ok) return base;
    const plan = planRes.value;
    const baseState = metcon.intervalState ?? createInitialIntervalExecutionState(plan);
    if (baseState.phase === 'completed' || baseState.phase === 'awaiting_prescription') {
      return base;
    }
    const effectivePhaseStartMs =
      baseState.phaseStartedAtMs && Number.isFinite(baseState.phaseStartedAtMs)
        ? baseState.phaseStartedAtMs
        : metcon.activeTimerStartedAt;
    const alignedState =
      baseState.phaseStartedAtMs === effectivePhaseStartMs
        ? baseState
        : { ...baseState, phaseStartedAtMs: effectivePhaseStartMs };
    const priorRunElapsedSec = Math.max(
      0,
      Math.floor((effectivePhaseStartMs - metcon.activeTimerStartedAt) / 1000)
    );
    const { activeElapsedConsumedSec } = advanceIntervalStateByTimeWithElapsed(
      plan,
      alignedState,
      nowMs
    );
    const computed = base + priorRunElapsedSec + activeElapsedConsumedSec;
    const totalPrescribed = plan.durationSummary.prescribedDurationSec;
    if (totalPrescribed !== null && totalPrescribed > 0) {
      return Math.min(totalPrescribed, computed);
    }
    return computed;
  }
  const effectiveCap = getEffectiveMetconTimeCapSec(metcon);
  if (effectiveCap && effectiveCap > 0 && metcon.type !== 'free') {
    return Math.min(effectiveCap, rawElapsed);
  }
  return rawElapsed;
}

export function hasMetconExecutionProgress(metcon: MetconResultLog, nowMs = Date.now()): boolean {
  if (metcon.type === 'interval') {
    return (
      resolveMetconElapsedSec(metcon, nowMs) > 0 ||
      hasIntervalExecutionProgress(metcon.intervalState) ||
      Boolean(metcon.activeTimerStartedAt)
    );
  }
  const effectiveElapsed = resolveMetconElapsedSec(metcon, nowMs);
  return (
    effectiveElapsed > 0 ||
    (metcon.roundsCompleted || 0) > 0 ||
    (metcon.partialReps || 0) > 0 ||
    Boolean(metcon.finishedBeforeCap) ||
    Boolean(metcon.activeTimerStartedAt)
  );
}

export function isMetconExecutionCompleted(metcon: MetconResultLog, nowMs = Date.now()): boolean {
  const effectiveElapsed = resolveMetconElapsedSec(metcon, nowMs);
  const effectiveCap = getEffectiveMetconTimeCapSec(metcon);

  if (metcon.type === 'for_time') {
    if (metcon.finishedBeforeCap) return true;
    if (
      typeof metcon.targetRounds === 'number' &&
      Number.isFinite(metcon.targetRounds) &&
      metcon.targetRounds > 0 &&
      (metcon.roundsCompleted || 0) >= metcon.targetRounds
    ) {
      return true;
    }
    if (effectiveCap && effectiveElapsed >= effectiveCap) {
      return true;
    }
    return false;
  }

  if (metcon.type === 'rounds_cap') {
    return Boolean(effectiveCap && effectiveElapsed >= effectiveCap);
  }

  if (metcon.type === 'emom') {
    const totalEmom = getMetconEmomTotalDurationSec(metcon);
    return totalEmom !== undefined && totalEmom > 0 && effectiveElapsed >= totalEmom;
  }

  if (metcon.type === 'amrap') {
    return Boolean(effectiveCap && effectiveElapsed >= effectiveCap);
  }

  if (metcon.type === 'tabata') {
    const tabataTotal = getTabataTotalDurationSec(metcon);
    return tabataTotal !== undefined && tabataTotal > 0 && effectiveElapsed >= tabataTotal;
  }

  if (metcon.type === 'interval') {
    const counts = countCompletedIntervalStations(metcon.intervalState);
    return counts.totalCount > 0 && counts.allCompleted;
  }

  return false;
}

export function resolveMetconExecutionStatus(
  metcon: MetconResultLog,
  nowMs = Date.now()
): ActivityExecutionStatus {
  if (metcon.executionStatus === 'skipped') return 'skipped';
  if (isMetconExecutionCompleted(metcon, nowMs)) return 'completed';
  if (hasMetconExecutionProgress(metcon, nowMs) || metcon.executionStatus === 'started') {
    return 'started';
  }
  return 'planned';
}

export interface MetconCompletionRecordOptions {
  readonly timerOutcomeOverride?: MetconTimerOutcome;
  readonly userConfirmedComplete?: boolean;
}

/**
 * Derives the mechanical clock outcome (`MetconTimerOutcome`) separately from
 * work completion (`MetconCompletionState`).
 * - Pausing (`!activeTimerStartedAt` without explicit interrupt) remains `'running'`.
 * - An explicit persisted `'interrupted'` outcome is respected while paused.
 * - For Time distinguishes `'protocol_finished'` (before cap / no cap) from `'time_cap_reached'`.
 * - Timed window / interval protocols (`amrap`, `rounds_cap`, `emom`, `tabata`) emit `'protocol_finished'`
 *   when elapsed time reaches their effective duration; invalid EMOM/Tabata configs never auto-finish.
 */
export function deriveMetconTimerOutcome(
  metcon: MetconResultLog,
  nowMs = Date.now()
): MetconTimerOutcome {
  if (metcon.completionRecord?.timerOutcome === 'interrupted' && !metcon.activeTimerStartedAt) {
    return 'interrupted';
  }

  const effectiveElapsed = resolveMetconElapsedSec(metcon, nowMs);
  const effectiveCap = getEffectiveMetconTimeCapSec(metcon);

  if (metcon.type === 'for_time') {
    const hasPositiveTarget =
      typeof metcon.targetRounds === 'number' &&
      Number.isInteger(metcon.targetRounds) &&
      metcon.targetRounds > 0;
    const isTargetReached =
      hasPositiveTarget &&
      typeof metcon.roundsCompleted === 'number' &&
      Number.isFinite(metcon.roundsCompleted) &&
      metcon.roundsCompleted >= metcon.targetRounds!;
    const isCapReached = Boolean(effectiveCap && effectiveCap > 0 && effectiveElapsed >= effectiveCap);

    if (metcon.finishedBeforeCap && !isCapReached) {
      return 'protocol_finished';
    }
    if (isCapReached) {
      return 'time_cap_reached';
    }
    if (isTargetReached) {
      return 'protocol_finished';
    }
    if (hasMetconExecutionProgress(metcon, nowMs) || metcon.executionStatus === 'started') {
      return 'running';
    }
    return 'not_started';
  }

  if (metcon.type === 'amrap') {
    if (effectiveCap && effectiveCap > 0 && effectiveElapsed >= effectiveCap) {
      return 'protocol_finished';
    }
    if (hasMetconExecutionProgress(metcon, nowMs) || metcon.executionStatus === 'started') {
      return 'running';
    }
    return 'not_started';
  }

  if (metcon.type === 'rounds_cap') {
    if (effectiveCap && effectiveCap > 0 && effectiveElapsed >= effectiveCap) {
      const hasPositiveTarget =
        typeof metcon.targetRounds === 'number' &&
        Number.isInteger(metcon.targetRounds) &&
        metcon.targetRounds > 0;
      const isTargetReached =
        hasPositiveTarget &&
        typeof metcon.roundsCompleted === 'number' &&
        Number.isFinite(metcon.roundsCompleted) &&
        metcon.roundsCompleted >= metcon.targetRounds!;
      return isTargetReached ? 'protocol_finished' : 'time_cap_reached';
    }
    if (hasMetconExecutionProgress(metcon, nowMs) || metcon.executionStatus === 'started') {
      return 'running';
    }
    return 'not_started';
  }

  if (metcon.type === 'emom') {
    const totalEmom = getMetconEmomTotalDurationSec(metcon);
    if (totalEmom !== undefined && totalEmom > 0 && effectiveElapsed >= totalEmom) {
      return 'protocol_finished';
    }
    if (hasMetconExecutionProgress(metcon, nowMs) || metcon.executionStatus === 'started') {
      return 'running';
    }
    return 'not_started';
  }

  if (metcon.type === 'tabata') {
    const tabataTotal = getTabataTotalDurationSec(metcon);
    if (tabataTotal !== undefined && tabataTotal > 0 && effectiveElapsed >= tabataTotal) {
      return 'protocol_finished';
    }
    if (hasMetconExecutionProgress(metcon, nowMs) || metcon.executionStatus === 'started') {
      return 'running';
    }
    return 'not_started';
  }

  if (metcon.type === 'interval') {
    return computeIntervalTimerOutcome(metcon.intervalState);
  }

  if (hasMetconExecutionProgress(metcon, nowMs) || metcon.executionStatus === 'started') {
    return 'running';
  }
  return 'not_started';
}

/**
 * Resolves the canonical `MetconCompletionRecord` by delegating strictly to
 * `resolveCompletionOutcome` from `metconDomainContracts`.
 * - Passes `targetRounds` for `for_time` and `rounds_cap` (never for `amrap`, `emom`, `tabata`, `interval`).
 * - Passes `stationResults` for `interval` (cursor alone never proves completion).
 * - Preserves an explicit persisted `manualConfirmationApplied` unless explicitly overridden.
 */
export function resolveMetconCompletionRecord(
  metcon: MetconResultLog,
  nowMs = Date.now(),
  options?: MetconCompletionRecordOptions
): MetconCompletionRecord {
  const timerOutcome = options?.timerOutcomeOverride ?? deriveMetconTimerOutcome(metcon, nowMs);
  const userConfirmedComplete =
    options?.userConfirmedComplete ??
    (metcon.completionRecord?.manualConfirmationApplied === true);

  if (metcon.type === 'interval') {
    return resolveCompletionOutcome({
      protocolKind: 'interval',
      timerOutcome,
      ...(metcon.intervalState?.stationResults
        ? { stationResults: metcon.intervalState.stationResults }
        : {}),
      userConfirmedComplete
    });
  }

  const hasValidTargetRounds =
    (metcon.type === 'for_time' || metcon.type === 'rounds_cap') &&
    typeof metcon.targetRounds === 'number' &&
    Number.isInteger(metcon.targetRounds) &&
    metcon.targetRounds > 0;

  return resolveCompletionOutcome({
    protocolKind: metcon.type,
    timerOutcome,
    ...(typeof metcon.roundsCompleted === 'number' && Number.isFinite(metcon.roundsCompleted)
      ? { roundsCompleted: metcon.roundsCompleted }
      : {}),
    ...(hasValidTargetRounds ? { targetRounds: metcon.targetRounds } : {}),
    ...(typeof metcon.partialReps === 'number' && Number.isFinite(metcon.partialReps)
      ? { partialReps: metcon.partialReps }
      : {}),
    userConfirmedComplete
  });
}

/**
 * Determines whether a METCON movement counts as bodyweight for caloric stature scaling,
 * strictly respecting the S1-R / S1-U / S2 / S3 semantic snapshot contract:
 * - S1-R ('resolved'): uses frozen snapshot.isBodyweight === true (no equipment/name fallback)
 * - S1-U ('unresolved'): conservative false (no name or catalog lookup)
 * - S2 ('legacy_missing'): preserves legacy isBodyweightExerciseName(mv.name)
 * - S3 ('invalid') / unexpected: conservative false (no fallback)
 */
export function isMetconMovementBodyweight(mv: MetconMovementItem): boolean {
  const classification = classifyMetconMovementSemanticSnapshot(mv.semanticSnapshot);
  switch (classification.status) {
    case 'resolved':
      return classification.snapshot.isBodyweight === true;
    case 'unresolved':
      return false;
    case 'legacy_missing':
      return isBodyweightExerciseName(mv.name);
    case 'invalid':
    default:
      return false;
  }
}

/**
 * Estimates total energy expenditure (kcal) for ANY started workout session,
 * integrating:
 * 1. User biometric profile (gender, weight, height, age) via Mifflin-St Jeor + Keytel
 * 2. Exercises actually performed (completed sets, reps, load tonnage, category MET, Metcon, Cardio)
 * 3. Connected heart rate strap samples / live BPM (if connected or stored in session)
 */
export function calculateSessionCalories(
  session: WorkoutSessionLog,
  variants: ExerciseVariant[],
  userProfile?: CardioUserProfile,
  liveHr?: LiveHeartRateInput
): WorkoutCalorieEstimate {
  const profile = userProfile || session.cardioSessionConfig?.userProfile || getSavedUserProfile();
  const bmrPerMin = calculateBmrPerMin(profile);

  // Merge stored session HR data with live strap telemetry if currently connected,
  // strictly excluding simulated (Demo) samples, simulated summaries, and invalid BPMs/timestamps.
  const storedHr: HeartRateSessionData | undefined = session.heartRateData;
  const usableLiveSamples: HeartRateSample[] =
    liveHr && !liveHr.isSimulated && Array.isArray(liveHr.samples)
      ? liveHr.samples.filter(
          s =>
            Boolean(s) &&
            s.isSimulated !== true &&
            Number.isFinite(s.timestamp) &&
            isValidHeartRateBpm(s.bpm)
        )
      : [];
  const usableStoredSamples: HeartRateSample[] =
    storedHr && !storedHr.isSimulated && Array.isArray(storedHr.samples)
      ? storedHr.samples.filter(
          s =>
            Boolean(s) &&
            s.isSimulated !== true &&
            Number.isFinite(s.timestamp) &&
            isValidHeartRateBpm(s.bpm)
        )
      : [];
  const rawValidSamples = usableLiveSamples.length > 0 ? usableLiveSamples : usableStoredSamples;
  const sortedValidSamples = rawValidSamples
    .slice()
    .sort((a, b) => a.timestamp - b.timestamp);

  const hasAnyLiveSamplesArray = Boolean(
    liveHr && Array.isArray(liveHr.samples) && liveHr.samples.length > 0
  );
  const hasAnyStoredSamplesArray = Boolean(
    storedHr && Array.isArray(storedHr.samples) && storedHr.samples.length > 0
  );
  // Solo record legacy salvati senza array samples possono usare avgBpm storico come fallback scalare;
  // una sessione live o con 1 solo campione non estrapola mai BPM scalari sull'intera seduta.
  const storedScalarAllowed = Boolean(
    storedHr &&
      !storedHr.isSimulated &&
      !liveHr &&
      !hasAnyStoredSamplesArray &&
      !hasAnyLiveSamplesArray &&
      isValidHeartRateBpm(storedHr.avgBpm)
  );

  // 1. Resistance & Accessory Exercises Performed
  let strengthKcalFloat = 0;
  let completedSetsCount = 0;
  let estimatedStrengthMinutes = 0;
  let mechanicalTonnageBonus = 0;

  session.exerciseLogs.forEach(log => {
    const completedSets = log.sets.filter(s => s.completed);
    if (completedSets.length === 0) return;

    const variant = variants.find(
      v => v.id === log.variantId || v.name.toLowerCase() === log.variantName.toLowerCase()
    );
    const category: ExerciseCategory =
      variant?.category || (log.isFondamentale ? 'fondamentale' : 'metabolico');
    const baseSetMet = getCategoryMet(category);
    const recoveryMet = category === 'fondamentale' || category === 'funzionale' ? 2.7 : 2.2;
    const recoveryMinPerSet = category === 'fondamentale' ? 1.0 : 0.8;

    completedSets.forEach(s => {
      completedSetsCount++;
      const reps = Math.max(1, s.actualReps || s.targetReps || 8);
      const bio = getBodyweightBiomechanics(variant || log.variantName, s.actualWeight || 0, profile);
      const isTimeBased = bio.isIsometric || variant?.defaultUnit === 'secondi' || (category === 'core' && reps >= 20);
      const activeWorkMin = isTimeBased
        ? Math.max(0.45, Math.min(3.0, reps / 60))
        : Math.max(0.45, Math.min(2.2, reps * 0.065));

      const setMet = bio.isBodyweight
        ? bio.isIsometric
          ? Math.max(baseSetMet, 4.4)
          : bio.ratio >= 0.8
          ? Math.max(baseSetMet, 6.4)
          : Math.max(baseSetMet, 5.4)
        : baseSetMet;

      const load = bio.isBodyweight ? bio.mechanicalLoadPerRepKg : Math.max(0, s.actualWeight || 0);
      const effectiveRepsForWork = bio.isIsometric ? Math.max(1, reps / 15) : reps;
      const setTonnageBonus =
        load > 0
          ? Math.min(bio.isBodyweight ? 3.2 : 2.6, load * effectiveRepsForWork * (bio.isBodyweight ? 0.0026 : 0.0024))
          : 0.2;
      mechanicalTonnageBonus += setTonnageBonus;

      const activeCost = activeWorkMin * setMet * bmrPerMin * (bio.isBodyweight ? bio.statureWorkFactor : 1);
      const recoveryCost = recoveryMinPerSet * recoveryMet * bmrPerMin;

      strengthKcalFloat += activeCost + recoveryCost + setTonnageBonus;
      estimatedStrengthMinutes += activeWorkMin + recoveryMinPerSet;
    });
  });

  // 2. Metcon / CrossFit WOD Performed (exclude unstarted planned/skipped blocks)
  let metconKcalFloat = 0;
  let estimatedMetconMinutes = 0;
  const metconSkippedOrPlanned =
    (session.metconLog?.executionStatus === 'planned' && !session.metconLog?.activeTimerStartedAt) ||
    session.metconLog?.executionStatus === 'skipped';
  if (session.metconLog && !metconSkippedOrPlanned) {
    const m = session.metconLog;
    const isInvalidEmom = m.type === 'emom' && !resolveEmomTimingForRuntime(m).ok;
    const isInvalidTabata = m.type === 'tabata' && !resolveTabataTimingForRuntime(m).ok;
    const effectiveMetconElapsed = resolveMetconElapsedSec(m);
    const hasExplicitElapsed = effectiveMetconElapsed > 0;
    const hasActivity =
      hasExplicitElapsed ||
      (!isInvalidEmom && !isInvalidTabata && ((m.roundsCompleted || 0) > 0 || (m.partialReps || 0) > 0));
    if (hasActivity && ((!isInvalidEmom && !isInvalidTabata) || hasExplicitElapsed)) {
      if (hasExplicitElapsed) {
        estimatedMetconMinutes = effectiveMetconElapsed / 60;
      } else {
        const effectiveCapSec = getEffectiveMetconTimeCapSec(m);
        const capMin = effectiveCapSec && effectiveCapSec > 0 ? effectiveCapSec / 60 : 20;
        estimatedMetconMinutes = Math.min(
          capMin,
          Math.max(2.5, (m.roundsCompleted || 0) * 1.9 + ((m.partialReps || 0) > 0 ? 1 : 0))
        );
      }
      const rpeFactor = m.rpe ? 0.72 + (Math.max(4, Math.min(10, m.rpe)) / 10) * 0.42 : 1.0;
      const bwMovesCount = (m.movements || []).filter(isMetconMovementBodyweight).length;
      const bwFraction = m.movements && m.movements.length > 0 ? bwMovesCount / m.movements.length : 0;
      const statureMetconFactor = 1 + (getStatureWorkFactor(profile) - 1) * (0.35 + 0.65 * bwFraction);
      const metconMet = 8.5 * rpeFactor * statureMetconFactor;
      const weightMetPerMin = (metconMet * 3.5 * profile.weightKg) / 200;
      const bmrMetPerMin = metconMet * bmrPerMin;
      metconKcalFloat = estimatedMetconMinutes * (weightMetPerMin * 0.5 + bmrMetPerMin * 0.5);
    }
  }

  // 3. Cardio Section (Live timer state takes precedence while active; MET-only baseline without HR shortcut)
  let cardioKcalFloat = 0;
  let cardioMetKcalFloat = 0;
  let estimatedCardioMinutes = 0;
  const cardioSkippedOrPlanned =
    session.cardioLog?.executionStatus === 'planned' ||
    session.cardioLog?.executionStatus === 'skipped';
  if (session.cardioLiveState && session.cardioLiveState.elapsedSec > 0) {
    estimatedCardioMinutes = session.cardioLiveState.elapsedSec / 60;
    cardioMetKcalFloat = calculateCardioCalories(
      session.cardioLiveState.elapsedSec,
      undefined,
      session.cardioLiveState.equipment,
      profile
    );
    cardioKcalFloat = cardioMetKcalFloat;
  } else if (session.cardioLog && !cardioSkippedOrPlanned && session.cardioLog.durationMin > 0) {
    estimatedCardioMinutes = session.cardioLog.durationMin;
    cardioMetKcalFloat = calculateCardioCalories(
      session.cardioLog.durationMin * 60,
      undefined,
      session.cardioLog.equipment,
      profile
    );
    if (session.cardioLog.caloriesKcal && session.cardioLog.caloriesKcal > 0) {
      cardioKcalFloat = session.cardioLog.caloriesKcal;
    } else {
      cardioKcalFloat = cardioMetKcalFloat;
    }
  }

  const strengthKcal = Math.round(strengthKcalFloat);
  const metconKcal = Math.round(metconKcalFloat);
  const cardioKcal = Math.round(cardioKcalFloat);
  const exerciseTotalKcal = strengthKcal + metconKcal + cardioKcal;

  const hasPerformedCardioActivity = Boolean(
    (session.cardioLiveState && session.cardioLiveState.elapsedSec > 0) ||
      (session.cardioLog && !cardioSkippedOrPlanned && session.cardioLog.durationMin > 0)
  );
  const hasPerformedMetconActivity = Boolean(
    session.metconLog && !metconSkippedOrPlanned && estimatedMetconMinutes > 0
  );

  // If a standalone cardio session was skipped / had 0 work performed, it must always yield 0 kcal
  // regardless of connected BLE HR samples.
  if (session.routineId === 'cardio_standalone' && !hasPerformedCardioActivity && !hasPerformedMetconActivity && completedSetsCount === 0) {
    return {
      totalKcal: 0,
      strengthKcal: 0,
      metconKcal: 0,
      cardioKcal: 0,
      hrMeasuredKcal: 0,
      hrMonitoredSec: 0,
      completedSetsCount: 0,
      source: 'exercises',
      avgBpmUsed: undefined
    };
  }

  // 4. Heart Rate Strap Integration (real-delta temporal Keytel integration on sorted samples >= 2)
  let hrMeasuredKcalFloat = 0;
  let hrMonitoredSec = 0;
  let hrAvgBpmCandidate: number | undefined;

  const scopedIntervals =
    session.routineId === 'cardio_standalone' &&
    session.cardioLiveState?.activeIntervals &&
    session.cardioLiveState.activeIntervals.length > 0
      ? session.cardioLiveState.activeIntervals
      : undefined;

  if (scopedIntervals) {
    const nowRefMs = Date.now();
    const usedSamplesForAvg: HeartRateSample[] = [];
    for (const iv of scopedIntervals) {
      const endMs = iv.endMs ?? nowRefMs;
      const inInterval = sortedValidSamples.filter(
        s => s.timestamp >= iv.startMs && s.timestamp <= endMs
      );
      if (inInterval.length > 0) {
        usedSamplesForAvg.push(...inInterval);
      }
      if (inInterval.length >= 2) {
        for (let i = 1; i < inInterval.length; i++) {
          const prev = inInterval[i - 1];
          const curr = inInterval[i];
          const deltaMs = curr.timestamp - prev.timestamp;
          if (deltaMs <= 0 || deltaMs > MAX_VALID_SAMPLE_GAP_MS) {
            continue;
          }
          const dtSec = deltaMs / 1000;
          hrMonitoredSec += dtSec;
          const kcalPerMin = calculateKeytelCalPerMin(prev.bpm, profile);
          hrMeasuredKcalFloat += kcalPerMin * (dtSec / 60);
        }
      }
    }
    if (hrMonitoredSec > 0 && usedSamplesForAvg.length > 0) {
      hrAvgBpmCandidate = Math.round(
        usedSamplesForAvg.reduce((sum, s) => sum + s.bpm, 0) / usedSamplesForAvg.length
      );
    }
  } else if (sortedValidSamples.length >= 2) {
    for (let i = 1; i < sortedValidSamples.length; i++) {
      const prev = sortedValidSamples[i - 1];
      const curr = sortedValidSamples[i];
      const deltaMs = curr.timestamp - prev.timestamp;
      if (deltaMs <= 0 || deltaMs > MAX_VALID_SAMPLE_GAP_MS) {
        continue;
      }
      const dtSec = deltaMs / 1000;
      hrMonitoredSec += dtSec;
      const kcalPerMin = calculateKeytelCalPerMin(prev.bpm, profile);
      hrMeasuredKcalFloat += kcalPerMin * (dtSec / 60);
    }
    if (hrMonitoredSec > 0) {
      hrAvgBpmCandidate = Math.round(
        sortedValidSamples.reduce((sum, s) => sum + s.bpm, 0) / sortedValidSamples.length
      );
    }
  } else if (storedScalarAllowed && isValidHeartRateBpm(storedHr?.avgBpm)) {
    // Fallback compatibile solo per record legacy senza campioni salvati
    const liveElapsedSec =
      session.durationSec > 0
        ? session.durationSec
        : session.startTime
        ? Math.max(0, Math.floor((Date.now() - session.startTime) / 1000))
        : 0;
    const fallbackSec =
      session.routineId === 'cardio_standalone'
        ? Math.max(liveElapsedSec, Math.round(estimatedCardioMinutes * 60))
        : Math.max(
            liveElapsedSec,
            Math.round(
              (estimatedStrengthMinutes + estimatedMetconMinutes + estimatedCardioMinutes) * 60
            )
          );
    if (fallbackSec > 0) {
      hrMonitoredSec = fallbackSec;
      hrMeasuredKcalFloat = calculateKeytelCalPerMin(storedHr.avgBpm, profile) * (fallbackSec / 60);
      hrAvgBpmCandidate = Math.round(storedHr.avgBpm);
    }
  }

  const hrMeasuredKcal = Math.round(hrMeasuredKcalFloat);
  const totalEstimatedActiveSec = Math.max(
    60,
    Math.round((estimatedStrengthMinutes + estimatedMetconMinutes + estimatedCardioMinutes) * 60)
  );

  // Combina spesa HR reale e fallback MET/esercizi con classificazione coerente della sorgente
  let totalKcal = exerciseTotalKcal;
  let source: WorkoutCalorieEstimate['source'] = 'exercises';

  if (hrMonitoredSec >= 5 && hrMeasuredKcal > 0) {
    if (session.routineId === 'cardio_standalone') {
      const cardioTargetSec =
        session.cardioLiveState && session.cardioLiveState.elapsedSec > 0
          ? session.cardioLiveState.elapsedSec
          : Math.max(session.durationSec || 0, Math.round(estimatedCardioMinutes * 60));

      if (cardioTargetSec > 0) {
        const coverage = Math.min(1, hrMonitoredSec / cardioTargetSec);
        if (coverage >= 0.8) {
          totalKcal = hrMeasuredKcal;
          source = 'heart_rate';
        } else {
          const uncoveredRatio = 1 - coverage;
          totalKcal = Math.round(hrMeasuredKcalFloat + cardioMetKcalFloat * uncoveredRatio);
          source = 'hybrid';
        }
      } else {
        totalKcal = hrMeasuredKcal;
        source = 'heart_rate';
      }
    } else {
      const coverage = Math.min(1, hrMonitoredSec / totalEstimatedActiveSec);
      const anaerobicCorrection = Math.round(mechanicalTonnageBonus * 0.45);
      if (coverage >= 0.8) {
        totalKcal = hrMeasuredKcal + anaerobicCorrection;
        source = strengthKcal > 0 || metconKcal > 0 ? 'hybrid' : 'heart_rate';
      } else {
        const unmonitoredRatio = 1 - coverage;
        totalKcal = Math.round(
          hrMeasuredKcalFloat +
            exerciseTotalKcal * unmonitoredRatio +
            anaerobicCorrection * coverage
        );
        source = 'hybrid';
      }
    }
  }

  return {
    totalKcal: Math.max(0, Math.round(totalKcal)),
    strengthKcal,
    metconKcal,
    cardioKcal,
    hrMeasuredKcal,
    hrMonitoredSec: Math.round(hrMonitoredSec),
    completedSetsCount,
    source,
    avgBpmUsed: source !== 'exercises' ? hrAvgBpmCandidate : undefined
  };
}
