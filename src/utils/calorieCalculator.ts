import {
  CardioUserProfile,
  ExerciseCategory,
  ExerciseVariant,
  HeartRateSample,
  HeartRateSessionData,
  WorkoutSessionLog
} from '../types/workout';
import {
  getBodyweightBiomechanics,
  getStatureWorkFactor,
  isBodyweightExerciseName
} from './bodyweight';
import {
  STORAGE_KEYS,
  StorageResult,
  safeGetStorageItem,
  safeSetJson
} from './storagePersistence';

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

  if (currentOrAvgBpm && currentOrAvgBpm > 45 && currentOrAvgBpm < 240) {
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
  // strictly excluding simulated (Demo) samples and simulated session summaries.
  const storedHr: HeartRateSessionData | undefined = session.heartRateData;
  const usableLiveSamples: HeartRateSample[] =
    liveHr && !liveHr.isSimulated && Array.isArray(liveHr.samples)
      ? liveHr.samples.filter(s => Boolean(s) && s.isSimulated !== true && s.bpm > 45 && s.bpm < 240)
      : [];
  const usableStoredSamples: HeartRateSample[] =
    storedHr && !storedHr.isSimulated && Array.isArray(storedHr.samples)
      ? storedHr.samples.filter(s => Boolean(s) && s.isSimulated !== true && s.bpm > 45 && s.bpm < 240)
      : [];
  const validSamples = usableLiveSamples.length > 0 ? usableLiveSamples : usableStoredSamples;

  const liveScalarAllowed = Boolean(
    liveHr &&
      !liveHr.isSimulated &&
      liveHr.isConnected &&
      !(Array.isArray(liveHr.samples) && liveHr.samples.length > 0 && usableLiveSamples.length === 0)
  );
  const storedScalarAllowed = Boolean(
    storedHr &&
      !storedHr.isSimulated &&
      (!Array.isArray(storedHr.samples) || storedHr.samples.length === 0)
  );

  const avgBpmCandidate =
    validSamples.length > 0
      ? Math.round(validSamples.reduce((sum, s) => sum + s.bpm, 0) / validSamples.length)
      : liveScalarAllowed && liveHr?.avgBpm && liveHr.avgBpm > 45 && liveHr.avgBpm < 240
      ? liveHr.avgBpm
      : liveScalarAllowed && liveHr?.currentBpm && liveHr.currentBpm > 45 && liveHr.currentBpm < 240
      ? liveHr.currentBpm
      : storedScalarAllowed && storedHr?.avgBpm && storedHr.avgBpm > 45 && storedHr.avgBpm < 240
      ? storedHr.avgBpm
      : undefined;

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

  // 2. Metcon / CrossFit WOD Performed
  let metconKcalFloat = 0;
  let estimatedMetconMinutes = 0;
  if (session.metconLog) {
    const m = session.metconLog;
    const hasActivity =
      (m.elapsedTimeSec || 0) > 0 || (m.roundsCompleted || 0) > 0 || (m.partialReps || 0) > 0;
    if (hasActivity) {
      if (m.elapsedTimeSec && m.elapsedTimeSec > 0) {
        estimatedMetconMinutes = m.elapsedTimeSec / 60;
      } else {
        const capMin = m.timeCapSec ? m.timeCapSec / 60 : 20;
        estimatedMetconMinutes = Math.min(
          capMin,
          Math.max(2.5, (m.roundsCompleted || 0) * 1.9 + ((m.partialReps || 0) > 0 ? 1 : 0))
        );
      }
      const rpeFactor = m.rpe ? 0.72 + (Math.max(4, Math.min(10, m.rpe)) / 10) * 0.42 : 1.0;
      const bwMovesCount = (m.movements || []).filter(mv => isBodyweightExerciseName(mv.name)).length;
      const bwFraction = m.movements && m.movements.length > 0 ? bwMovesCount / m.movements.length : 0;
      const statureMetconFactor = 1 + (getStatureWorkFactor(profile) - 1) * (0.35 + 0.65 * bwFraction);
      const metconMet = 8.5 * rpeFactor * statureMetconFactor;
      const weightMetPerMin = (metconMet * 3.5 * profile.weightKg) / 200;
      const bmrMetPerMin = metconMet * bmrPerMin;
      metconKcalFloat = estimatedMetconMinutes * (weightMetPerMin * 0.5 + bmrMetPerMin * 0.5);
    }
  }

  // 3. Cardio Section (Live timer state takes precedence while active)
  let cardioKcalFloat = 0;
  let estimatedCardioMinutes = 0;
  if (session.cardioLiveState && session.cardioLiveState.elapsedSec > 0) {
    estimatedCardioMinutes = session.cardioLiveState.elapsedSec / 60;
    cardioKcalFloat = calculateCardioCalories(
      session.cardioLiveState.elapsedSec,
      avgBpmCandidate,
      session.cardioLiveState.equipment,
      profile
    );
  } else if (session.cardioLog && session.cardioLog.durationMin > 0) {
    estimatedCardioMinutes = session.cardioLog.durationMin;
    if (session.cardioLog.caloriesKcal && session.cardioLog.caloriesKcal > 0) {
      cardioKcalFloat = session.cardioLog.caloriesKcal;
    } else {
      cardioKcalFloat = calculateCardioCalories(
        session.cardioLog.durationMin * 60,
        avgBpmCandidate,
        session.cardioLog.equipment,
        profile
      );
    }
  }

  const strengthKcal = Math.round(strengthKcalFloat);
  const metconKcal = Math.round(metconKcalFloat);
  const cardioKcal = Math.round(cardioKcalFloat);
  const exerciseTotalKcal = strengthKcal + metconKcal + cardioKcal;

  // 4. Heart Rate Strap Integration (sample-by-sample Keytel integration when available)
  let hrMeasuredKcalFloat = 0;
  let hrMonitoredSec = 0;

  if (validSamples.length >= 2) {
    for (let i = 0; i < validSamples.length; i++) {
      const sample = validSamples[i];
      let dtSec = 1;
      if (i > 0) {
        const diff = (sample.timestamp - validSamples[i - 1].timestamp) / 1000;
        dtSec = diff > 0 ? Math.min(15, Math.max(0.5, diff)) : 1;
      }
      hrMonitoredSec += dtSec;
      const kcalPerMin = calculateKeytelCalPerMin(sample.bpm, profile);
      hrMeasuredKcalFloat += kcalPerMin * (dtSec / 60);
    }
  } else if (avgBpmCandidate && avgBpmCandidate > 45) {
    // Fallback when HR data only holds summary avgBpm without dense samples
    const liveElapsedSec =
      session.durationSec > 0
        ? session.durationSec
        : session.startTime
        ? Math.max(0, Math.floor((Date.now() - session.startTime) / 1000))
        : 0;
    const fallbackSec =
      session.routineId === 'cardio_standalone'
        ? Math.max(liveElapsedSec, Math.round(estimatedCardioMinutes * 60))
        : Math.max(liveElapsedSec, Math.round((estimatedStrengthMinutes + estimatedMetconMinutes + estimatedCardioMinutes) * 60));
    if (fallbackSec > 0) {
      hrMonitoredSec = fallbackSec;
      hrMeasuredKcalFloat = calculateKeytelCalPerMin(avgBpmCandidate, profile) * (fallbackSec / 60);
    }
  }

  const hrMeasuredKcal = Math.round(hrMeasuredKcalFloat);
  const totalEstimatedActiveSec = Math.max(
    60,
    Math.round((estimatedStrengthMinutes + estimatedMetconMinutes + estimatedCardioMinutes) * 60)
  );

  // Pure standalone cardio with HR or full-workout HR coverage
  let totalKcal = exerciseTotalKcal;
  let source: WorkoutCalorieEstimate['source'] = 'exercises';

  if (hrMonitoredSec >= 5 && hrMeasuredKcal > 0) {
    if (session.routineId === 'cardio_standalone') {
      totalKcal = Math.max(hrMeasuredKcal, cardioKcal);
      source = 'heart_rate';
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
    avgBpmUsed: avgBpmCandidate
  };
}
