import React, { createContext, useContext, useState, useEffect, useRef, useMemo, useCallback, ReactNode } from 'react';
import {
  WorkoutRoutine,
  ExerciseVariant,
  WorkoutSessionLog,
  ExerciseVariantStats,
  SuperSetPair,
  SetEntry,
  MetconConfig,
  MetconResultLog,
  ActivityExecutionStatus,
  HeartRateSessionData,
  CardioSessionConfig,
  CardioUserProfile,
  ActiveProgressionPlan,
  ProgressionApproachId,
  ProgressionLiftGoal,
  ProgressionLiftSessionSummary,
  PersistedRestTimerState
} from '../types/workout';
import { DEFAULT_WEEKLY_ROUTINES } from '../data/defaultProgram';
import { INITIAL_EXERCISE_VARIANTS } from '../data/defaultVariants';
import {
  getProgressionProgramById,
  getWeekPrescription,
  getDayPrescription,
  expandDayPrescriptionToSets,
  estimate1RM,
  roundToGymIncrement
} from '../data/progressionPrograms';
import { playTimerFinishBeep, playShortBeep, playCountdownWarningBeep } from '../utils/audio';
import {
  getSavedUserProfile,
  saveUserProfile,
  calculateSessionCalories,
  finalizeLiveCardioIntervals,
  isLiveCardioTargetCompleted,
  resolveMetconElapsedSec,
  resolveMetconExecutionStatus
} from '../utils/calorieCalculator';
import {
  estimateBodyweightAware1RM,
  getBodyweightBiomechanics,
  getEffectiveSetVolumeKg,
  isBodyweightVariant
} from '../utils/bodyweight';
import {
  STORAGE_KEYS,
  safeGetStorageItem,
  safeRemoveStorageItem,
  safeSetJson
} from '../utils/storagePersistence';
import {
  BackupExportResult,
  BackupRestoreResult,
  BackupValidationResult,
  ValidatedBackupPayload,
  createBackupExport as buildVersionedBackupExport,
  executeBackupRestore,
  validateAndParseBackup
} from '../utils/backupService';
import {
  INTERRUPTED_REST_MIN_RECORD_SEC,
  adjustRestTimerState,
  applyRestOutcomeToSession,
  buildClosureOutcomeForTimer,
  createRestTimerState,
  deriveRestTimerSnapshot,
  finalizeSessionRestForArchive,
  pauseRestTimerState,
  reconcileRestTimerState,
  reconcileSessionRestOnHydration,
  resumeRestTimerState
} from '../utils/restTimerEngine';
import { useOptionalTheme } from './ThemeContext';

// Initial default weights for common exercises to provide a great out-of-the-box experience
const INITIAL_VARIANT_WEIGHTS: Record<string, ExerciseVariantStats> = {
  back_squat: {
    variantId: 'back_squat',
    variantName: 'Back squat',
    maxWeightKg: 80,
    lastUsedWeightKg: 80,
    lastUsedReps: 5,
    lastTrainedDate: '2026-11-02',
    progressionStreak: 1,
    history: [
      {
        date: '2026-11-02',
        sets: [
          { weight: 80, reps: 5, completed: true },
          { weight: 80, reps: 5, completed: true },
          { weight: 80, reps: 5, completed: true },
          { weight: 80, reps: 5, completed: true }
        ],
        maxWeight: 80,
        volumeKg: 1600
      }
    ]
  },
  panca_piana: {
    variantId: 'panca_piana',
    variantName: 'Panca piana bilanciere',
    maxWeightKg: 70,
    lastUsedWeightKg: 70,
    lastUsedReps: 5,
    lastTrainedDate: '2026-11-02',
    progressionStreak: 1,
    history: [
      {
        date: '2026-11-02',
        sets: [
          { weight: 70, reps: 5, completed: true },
          { weight: 70, reps: 5, completed: true },
          { weight: 70, reps: 5, completed: true },
          { weight: 70, reps: 5, completed: true }
        ],
        maxWeight: 70,
        volumeKg: 1400
      }
    ]
  },
  rematore_panca_tbar: {
    variantId: 'rematore_panca_tbar',
    variantName: 'Rematore (petto poggiato o T-bar)',
    maxWeightKg: 55,
    lastUsedWeightKg: 55,
    lastUsedReps: 8,
    lastTrainedDate: '2026-11-02',
    progressionStreak: 1,
    history: [
      {
        date: '2026-11-02',
        sets: [
          { weight: 55, reps: 8, completed: true },
          { weight: 55, reps: 8, completed: true },
          { weight: 55, reps: 8, completed: true },
          { weight: 55, reps: 8, completed: true }
        ],
        maxWeight: 55,
        volumeKg: 1760
      }
    ]
  },
  military_press: {
    variantId: 'military_press',
    variantName: 'Military press',
    maxWeightKg: 45,
    lastUsedWeightKg: 45,
    lastUsedReps: 5,
    lastTrainedDate: '2026-11-02',
    progressionStreak: 1,
    history: [
      {
        date: '2026-11-02',
        sets: [
          { weight: 45, reps: 5, completed: true },
          { weight: 45, reps: 5, completed: true },
          { weight: 45, reps: 5, completed: true },
          { weight: 45, reps: 5, completed: true }
        ],
        maxWeight: 45,
        volumeKg: 900
      }
    ]
  },
  trazioni_sbarra: {
    variantId: 'trazioni_sbarra',
    variantName: 'Trazioni alla sbarra',
    maxWeightKg: 0,
    lastUsedWeightKg: 0,
    lastUsedReps: 5,
    lastTrainedDate: '2026-11-02',
    progressionStreak: 1,
    history: [
      {
        date: '2026-11-02',
        sets: [
          { weight: 0, reps: 5, completed: true },
          { weight: 0, reps: 5, completed: true },
          { weight: 0, reps: 5, completed: true },
          { weight: 0, reps: 5, completed: true }
        ],
        maxWeight: 0,
        volumeKg: 0
      }
    ]
  },
  hip_thrust: {
    variantId: 'hip_thrust',
    variantName: 'Hip thrust',
    maxWeightKg: 95,
    lastUsedWeightKg: 95,
    lastUsedReps: 7,
    lastTrainedDate: '2026-11-02',
    progressionStreak: 1,
    history: [
      {
        date: '2026-11-02',
        sets: [
          { weight: 95, reps: 7, completed: true },
          { weight: 95, reps: 7, completed: true },
          { weight: 95, reps: 7, completed: true },
          { weight: 95, reps: 7, completed: true }
        ],
        maxWeight: 95,
        volumeKg: 2660
      }
    ]
  },
  stacco_manubri: {
    variantId: 'stacco_manubri',
    variantName: 'Stacco con manubri',
    maxWeightKg: 22,
    lastUsedWeightKg: 22,
    lastUsedReps: 9,
    lastTrainedDate: '2026-11-02',
    progressionStreak: 1,
    history: []
  },
  push_press_manubri: {
    variantId: 'push_press_manubri',
    variantName: 'Push press con manubri',
    maxWeightKg: 16,
    lastUsedWeightKg: 16,
    lastUsedReps: 10,
    lastTrainedDate: '2026-11-02',
    progressionStreak: 1,
    history: []
  },
  push_up: {
    variantId: 'push_up',
    variantName: 'Push-up',
    maxWeightKg: 0,
    lastUsedWeightKg: 0,
    lastUsedReps: 12,
    lastTrainedDate: '2026-11-02',
    progressionStreak: 1,
    history: []
  },
  goblet_squat_pausa: {
    variantId: 'goblet_squat_pausa',
    variantName: 'Goblet squat con pausa',
    maxWeightKg: 20,
    lastUsedWeightKg: 20,
    lastUsedReps: 10,
    lastTrainedDate: '2026-11-02',
    progressionStreak: 1,
    history: []
  },
  farmer_walk: {
    variantId: 'farmer_walk',
    variantName: 'Farmer walk (manubri o kettlebell)',
    maxWeightKg: 24,
    lastUsedWeightKg: 24,
    lastUsedReps: 40,
    lastTrainedDate: '2026-11-02',
    progressionStreak: 1,
    history: []
  },
  kb_swing: {
    variantId: 'kb_swing',
    variantName: 'KB swing',
    maxWeightKg: 20,
    lastUsedWeightKg: 20,
    lastUsedReps: 12,
    lastTrainedDate: '2026-11-02',
    progressionStreak: 1,
    history: []
  },
  affondi_indietro_manubri: {
    variantId: 'affondi_indietro_manubri',
    variantName: 'Affondi indietro con manubri',
    maxWeightKg: 16,
    lastUsedWeightKg: 16,
    lastUsedReps: 10,
    lastTrainedDate: '2026-11-02',
    progressionStreak: 1,
    history: []
  },
  calf_raise_manubri: {
    variantId: 'calf_raise_manubri',
    variantName: 'Calf raise con manubri',
    maxWeightKg: 16,
    lastUsedWeightKg: 16,
    lastUsedReps: 15,
    lastTrainedDate: '2026-11-02',
    progressionStreak: 1,
    history: []
  },
  air_squat_fermo: {
    variantId: 'air_squat_fermo',
    variantName: 'Air squat con fermo in buca',
    maxWeightKg: 0,
    lastUsedWeightKg: 0,
    lastUsedReps: 15,
    lastTrainedDate: '2026-11-02',
    progressionStreak: 1,
    history: []
  },
  rematore_manubri_petto: {
    variantId: 'rematore_manubri_petto',
    variantName: 'Rematore con manubri, petto poggiato',
    maxWeightKg: 16,
    lastUsedWeightKg: 16,
    lastUsedReps: 15,
    lastTrainedDate: '2026-11-02',
    progressionStreak: 1,
    history: []
  }
};

export interface RestTimerState {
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

interface WorkoutContextType {
  routines: WorkoutRoutine[];
  variants: ExerciseVariant[];
  variantWeights: Record<string, ExerciseVariantStats>;
  sessionLogs: WorkoutSessionLog[];
  activeSession: WorkoutSessionLog | null;
  restTimer: RestTimerState;
  playedVolleyballFriday: boolean;
  userProfile: CardioUserProfile;
  updateUserProfile: (patch: Partial<CardioUserProfile>) => void;
  
  // Routine actions
  updateRoutine: (updated: WorkoutRoutine) => void;
  addRoutine: (newRoutine: WorkoutRoutine) => void;
  deleteRoutine: (routineId: string) => void;
  duplicateRoutine: (routineId: string) => WorkoutRoutine | null;
  resetRoutinesToDefault: () => void;
  swapExerciseInRoutine: (routineId: string, pairId: string, role: 'primary' | 'secondary', newVariantId: string) => void;
  
  // Variant actions
  addVariant: (newVariant: Omit<ExerciseVariant, 'id'>, initialWeightKg?: number) => ExerciseVariant;
  updateVariant: (variant: ExerciseVariant) => void;
  getVariantById: (id: string) => ExerciseVariant | undefined;
  getVariantsForPattern: (pattern: string) => ExerciseVariant[];
  
  // Weight & History Tracking
  getWeightStatsForVariant: (variantId: string) => ExerciseVariantStats | undefined;
  getLastRecordedWeightForVariant: (variantId: string, variantName?: string) => number;
  recordExerciseSetWeight: (variantId: string, weightKg: number, reps: number, dateIso?: string, explicitVariantName?: string) => void;
  resetAllPRs: () => void;
  
  // Session actions
  startWorkout: (routineId: string) => void;
  startEmptyWorkout: (initialTitle?: string) => void;
  startMetconWorkout: (metcon: MetconResultLog, title?: string) => void;
  startCardioWorkout: (config: CardioSessionConfig) => void;
  saveSessionAsRoutine: (
    session: WorkoutSessionLog,
    options?: { title?: string; dayKey?: WorkoutRoutine['dayKey'] }
  ) => WorkoutRoutine;
  applyMetconToRoutine: (routineId: string, metcon: MetconConfig) => void;
  updateActiveSession: (updater: (prev: WorkoutSessionLog) => WorkoutSessionLog) => void;
  finishWorkout: (heartRateData?: HeartRateSessionData, sessionOverrides?: Partial<WorkoutSessionLog>) => void;
  discardActiveWorkout: () => void;
  deleteSessionLog: (id: string) => void;
  
  // Rest Timer & Real Rest Tracking
  startRestTimer: (seconds: number, label?: string, nextUp?: string) => void;
  pauseRestTimer: () => void;
  resumeRestTimer: () => void;
  addTimeRestTimer: (extraSeconds: number) => void;
  stopRestTimer: () => void;
  recordActualRestPeriod: (durationSec: number, targetSec: number, label: string) => void;

  // Guided Progression
  activeProgression: ActiveProgressionPlan | null;
  startProgressionPlan: (params: {
    approachId: ProgressionApproachId;
    daysPerWeek: number;
    durationWeeks?: number;
    lifts: ProgressionLiftGoal[];
  }) => ActiveProgressionPlan;
  updateProgressionPlan: (updater: (prev: ActiveProgressionPlan) => ActiveProgressionPlan) => void;
  stopProgressionPlan: () => void;
  startProgressionSession: (
    overrideWeek?: number,
    overrideDay?: number,
    planOverride?: ActiveProgressionPlan
  ) => void;

  // Volleyball toggle for Saturday fatigue management
  setPlayedVolleyballFriday: (played: boolean) => void;

  // Export / Import & Storage Protection
  storageWarning: string | null;
  dismissStorageWarning: () => void;
  exportUserData: () => string;
  importUserData: (jsonData: string) => boolean;
  createBackupExport: () => BackupExportResult;
  prepareBackupImport: (jsonData: string) => BackupValidationResult;
  commitBackupImport: (payload: ValidatedBackupPayload) => BackupRestoreResult;
}

const WorkoutContext = createContext<WorkoutContextType | undefined>(undefined);

export const WorkoutProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const themeContext = useOptionalTheme();
  const [storageWarning, setStorageWarning] = useState<string | null>(null);
  const skipSyncKeysRef = React.useRef<Set<string>>(new Set());

  const reportStorageError = React.useCallback((message: string) => {
    setStorageWarning(prev => (prev === message ? prev : message));
  }, []);

  const dismissStorageWarning = React.useCallback(() => {
    setStorageWarning(null);
    themeContext?.clearThemeStorageError();
  }, [themeContext]);

  const [userProfile, setUserProfile] = useState<CardioUserProfile>(() => getSavedUserProfile());

  const updateUserProfile = (patch: Partial<CardioUserProfile>) => {
    const updated = { ...userProfile, ...patch };
    const saveRes = saveUserProfile(updated);
    if (!saveRes.ok) {
      reportStorageError(saveRes.error.message);
    }
    setUserProfile(updated);
  };

  // 1. Routines state
  const [routines, setRoutines] = useState<WorkoutRoutine[]>(() => {
    try {
      const readRes = safeGetStorageItem(STORAGE_KEYS.ROUTINES);
      if (readRes.ok && readRes.value) return JSON.parse(readRes.value);
    } catch (e) {
      console.error('Failed to load routines:', e);
    }
    return DEFAULT_WEEKLY_ROUTINES;
  });

  // 2. Exercise Variants state
  const [variants, setVariants] = useState<ExerciseVariant[]>(() => {
    try {
      const readRes = safeGetStorageItem(STORAGE_KEYS.VARIANTS);
      if (readRes.ok && readRes.value) {
        const parsed: ExerciseVariant[] = JSON.parse(readRes.value);
        let didMigrate = false;
        const normalized = parsed.map(v => {
          if ((v.id === 'leg_extension' || v.id === 'leg_curl') && v.equipment === 'corpo libero') {
            didMigrate = true;
            return { ...v, equipment: 'cavi' as const };
          }
          return v;
        });
        const existingIds = new Set(normalized.map(v => v.id));
        const missingDefaults = INITIAL_EXERCISE_VARIANTS.filter(v => !existingIds.has(v.id));
        if (missingDefaults.length > 0 || didMigrate) {
          const merged = [...normalized, ...missingDefaults];
          safeSetJson(STORAGE_KEYS.VARIANTS, merged);
          return merged;
        }
        return normalized;
      }
    } catch (e) {
      console.error('Failed to load variants:', e);
    }
    return INITIAL_EXERCISE_VARIANTS;
  });

  // 3. Variant weight tracking state
  const [variantWeights, setVariantWeights] = useState<Record<string, ExerciseVariantStats>>(() => {
    try {
      const readRes = safeGetStorageItem(STORAGE_KEYS.VARIANT_WEIGHTS);
      if (readRes.ok && readRes.value) return JSON.parse(readRes.value);
    } catch (e) {
      console.error('Failed to load variant weights:', e);
    }
    return INITIAL_VARIANT_WEIGHTS;
  });

  // 4. Session Logs
  const [sessionLogs, setSessionLogs] = useState<WorkoutSessionLog[]>(() => {
    try {
      const readRes = safeGetStorageItem(STORAGE_KEYS.SESSION_LOGS);
      if (readRes.ok && readRes.value) return JSON.parse(readRes.value);
    } catch (e) {
      console.error('Failed to load session logs:', e);
    }
    return [];
  });

  // 5. Active Session (persisted so gym workout isn't lost on mobile refresh)
  const [activeSession, setActiveSession] = useState<WorkoutSessionLog | null>(() => {
    try {
      const readRes = safeGetStorageItem(STORAGE_KEYS.ACTIVE_SESSION);
      if (readRes.ok && readRes.value) {
        const parsed = JSON.parse(readRes.value) as WorkoutSessionLog | null;
        const reconciled = reconcileSessionRestOnHydration(parsed, Date.now());
        return reconciled.session;
      }
    } catch (e) {
      console.error('Failed to load active session:', e);
    }
    return null;
  });

  // 6. Rest Timer (stato persistito dentro activeSession.activeRestTimer; fallback in-memory solo se nessuna sessione attiva)
  const [orphanRestTimer, setOrphanRestTimer] = useState<PersistedRestTimerState | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  // 7. Volleyball toggle
  const [playedVolleyballFriday, setPlayedVolleyballFridayState] = useState<boolean>(() => {
    try {
      const readRes = safeGetStorageItem(STORAGE_KEYS.VOLLEYBALL_FRIDAY);
      return readRes.ok && readRes.value ? JSON.parse(readRes.value) : false;
    } catch {
      return false;
    }
  });

  const setPlayedVolleyballFriday = (played: boolean) => {
    setPlayedVolleyballFridayState(played);
    const writeRes = safeSetJson(STORAGE_KEYS.VOLLEYBALL_FRIDAY, played);
    if (!writeRes.ok) {
      reportStorageError(writeRes.error.message);
    }
  };

  // 8. PRs reset timestamp
  const [prsResetAt, setPrsResetAt] = useState<number | null>(() => {
    try {
      const readRes = safeGetStorageItem(STORAGE_KEYS.PRS_RESET_AT);
      return readRes.ok && readRes.value ? JSON.parse(readRes.value) : null;
    } catch {
      return null;
    }
  });

  // 9. Active Guided Progression Plan
  const [activeProgression, setActiveProgression] = useState<ActiveProgressionPlan | null>(() => {
    try {
      const readRes = safeGetStorageItem(STORAGE_KEYS.ACTIVE_PROGRESSION);
      if (readRes.ok && readRes.value) return JSON.parse(readRes.value);
    } catch (e) {
      console.error('Failed to load active progression:', e);
    }
    return null;
  });

  // Sync to localStorage (con controllo errori senza fallimenti silenziosi)
  useEffect(() => {
    if (skipSyncKeysRef.current.delete(STORAGE_KEYS.ROUTINES)) return;
    const res = safeSetJson(STORAGE_KEYS.ROUTINES, routines);
    if (!res.ok) reportStorageError(res.error.message);
  }, [routines, reportStorageError]);

  useEffect(() => {
    if (skipSyncKeysRef.current.delete(STORAGE_KEYS.VARIANTS)) return;
    const res = safeSetJson(STORAGE_KEYS.VARIANTS, variants);
    if (!res.ok) reportStorageError(res.error.message);
  }, [variants, reportStorageError]);

  useEffect(() => {
    if (skipSyncKeysRef.current.delete(STORAGE_KEYS.VARIANT_WEIGHTS)) return;
    const res = safeSetJson(STORAGE_KEYS.VARIANT_WEIGHTS, variantWeights);
    if (!res.ok) reportStorageError(res.error.message);
  }, [variantWeights, reportStorageError]);

  useEffect(() => {
    if (skipSyncKeysRef.current.delete(STORAGE_KEYS.SESSION_LOGS)) return;
    const res = safeSetJson(STORAGE_KEYS.SESSION_LOGS, sessionLogs);
    if (!res.ok) reportStorageError(res.error.message);
  }, [sessionLogs, reportStorageError]);

  useEffect(() => {
    if (skipSyncKeysRef.current.delete(STORAGE_KEYS.ACTIVE_SESSION)) return;
    if (activeSession) {
      const res = safeSetJson(STORAGE_KEYS.ACTIVE_SESSION, activeSession);
      if (!res.ok) reportStorageError(res.error.message);
    } else {
      const res = safeRemoveStorageItem(STORAGE_KEYS.ACTIVE_SESSION);
      if (!res.ok) reportStorageError(res.error.message);
    }
  }, [activeSession, reportStorageError]);

  useEffect(() => {
    if (skipSyncKeysRef.current.delete(STORAGE_KEYS.ACTIVE_PROGRESSION)) return;
    if (activeProgression) {
      const res = safeSetJson(STORAGE_KEYS.ACTIVE_PROGRESSION, activeProgression);
      if (!res.ok) reportStorageError(res.error.message);
    } else {
      const res = safeRemoveStorageItem(STORAGE_KEYS.ACTIVE_PROGRESSION);
      if (!res.ok) reportStorageError(res.error.message);
    }
  }, [activeProgression, reportStorageError]);

  const activeSessionRef = useRef<WorkoutSessionLog | null>(activeSession);
  activeSessionRef.current = activeSession;
  const orphanRestTimerRef = useRef<PersistedRestTimerState | null>(orphanRestTimer);
  orphanRestTimerRef.current = orphanRestTimer;

  const suppressedBeepIdsRef = useRef<Set<string>>(new Set());
  const announcedFinishIdsRef = useRef<Set<string>>(new Set());
  const lastWarnedSecRef = useRef<{ timerId: string; sec: number } | null>(null);

  const currentPersistedTimer: PersistedRestTimerState | null =
    activeSession !== null ? (activeSession.activeRestTimer ?? null) : orphanRestTimer;

  const restTimer: RestTimerState = useMemo(
    () => deriveRestTimerSnapshot(currentPersistedTimer, nowMs),
    [currentPersistedTimer, nowMs]
  );

  const reconcileExpiredAt = useCallback((atMs: number) => {
    const liveActive = activeSessionRef.current;
    if (liveActive) {
      const timer = liveActive.activeRestTimer;
      if (!timer) return;
      const result = reconcileRestTimerState(timer, atMs);
      if (result.kind !== 'completed') return;

      if (
        !suppressedBeepIdsRef.current.has(timer.id) &&
        !announcedFinishIdsRef.current.has(timer.id)
      ) {
        announcedFinishIdsRef.current.add(timer.id);
        playTimerFinishBeep();
      }

      setActiveSession(prev => {
        if (!prev || !prev.activeRestTimer || prev.activeRestTimer.id !== timer.id) {
          return prev;
        }
        const check = reconcileRestTimerState(prev.activeRestTimer, atMs);
        if (check.kind !== 'completed') return prev;
        return applyRestOutcomeToSession(prev, check.outcome, null);
      });
      return;
    }

    const orphan = orphanRestTimerRef.current;
    if (!orphan) return;
    const orphanRes = reconcileRestTimerState(orphan, atMs);
    if (orphanRes.kind === 'completed') {
      if (
        !suppressedBeepIdsRef.current.has(orphan.id) &&
        !announcedFinishIdsRef.current.has(orphan.id)
      ) {
        announcedFinishIdsRef.current.add(orphan.id);
        playTimerFinishBeep();
      }
      setOrphanRestTimer(null);
    }
  }, []);

  // Ticker leggero e risincronizzazione su visibilità/focus senza mai scrivere su localStorage ad ogni secondo
  useEffect(() => {
    if (!currentPersistedTimer || currentPersistedTimer.status !== 'running') {
      return;
    }

    const syncNow = () => {
      const t = Date.now();
      setNowMs(t);
      reconcileExpiredAt(t);
    };

    syncNow();
    const intervalId = window.setInterval(syncNow, 250);

    const handleVisibilityOrFocus = () => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        syncNow();
      }
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('focus', handleVisibilityOrFocus);
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    }

    return () => {
      window.clearInterval(intervalId);
      if (typeof window !== 'undefined') {
        window.removeEventListener('focus', handleVisibilityOrFocus);
      }
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      }
    };
  }, [currentPersistedTimer?.id, currentPersistedTimer?.status, currentPersistedTimer?.endsAt, reconcileExpiredAt]);

  // Segnale acustico conto alla rovescia (3-2-1) gestito fuori dagli state updater
  useEffect(() => {
    if (!currentPersistedTimer || currentPersistedTimer.status !== 'running') return;
    if (restTimer.secondsRemaining >= 1 && restTimer.secondsRemaining <= 3) {
      const prevWarn = lastWarnedSecRef.current;
      if (!prevWarn || prevWarn.timerId !== currentPersistedTimer.id || prevWarn.sec !== restTimer.secondsRemaining) {
        lastWarnedSecRef.current = { timerId: currentPersistedTimer.id, sec: restTimer.secondsRemaining };
        playCountdownWarningBeep();
      }
    }
  }, [currentPersistedTimer?.id, currentPersistedTimer?.status, restTimer.secondsRemaining]);

  const recordActualRestPeriod = (durationSec: number, targetSec: number, label: string) => {
    if (durationSec <= 0) return;
    setActiveSession(prev => {
      if (!prev) return null;
      const newPeriod = {
        timestamp: Date.now(),
        targetSec,
        durationSec,
        label
      };
      const periods = [...(prev.restPeriods || []), newPeriod];
      const totalRest = (prev.totalActualRestSec || 0) + durationSec;
      const avgRest = periods.length > 0 ? Math.round(totalRest / periods.length) : 0;
      return {
        ...prev,
        totalActualRestSec: totalRest,
        restPeriods: periods,
        averageRestSec: avgRest
      };
    });
  };

  const startRestTimer = (seconds: number, label = 'Recupero', nextUp?: string) => {
    const now = Date.now();
    playShortBeep(700, 0.08);
    const nextTimer = createRestTimerState({
      durationSeconds: seconds,
      label,
      nextUp,
      now
    });
    setNowMs(now);

    const prevTimerId = activeSessionRef.current?.activeRestTimer?.id ?? orphanRestTimerRef.current?.id;
    if (prevTimerId) {
      suppressedBeepIdsRef.current.add(prevTimerId);
    }

    if (activeSessionRef.current) {
      setActiveSession(prev => {
        if (!prev) return null;
        const previousTimer = prev.activeRestTimer;
        if (!previousTimer) {
          return {
            ...prev,
            activeRestTimer: nextTimer
          };
        }
        const prevOutcome = buildClosureOutcomeForTimer(
          previousTimer,
          now,
          INTERRUPTED_REST_MIN_RECORD_SEC
        );
        return applyRestOutcomeToSession(prev, prevOutcome, nextTimer);
      });
      return;
    }

    setOrphanRestTimer(nextTimer);
  };

  const pauseRestTimer = () => {
    const now = Date.now();
    setNowMs(now);

    if (activeSessionRef.current) {
      const current = activeSessionRef.current.activeRestTimer;
      const preview = pauseRestTimerState(current, now);
      if (
        preview.kind === 'completed' &&
        current &&
        !suppressedBeepIdsRef.current.has(current.id) &&
        !announcedFinishIdsRef.current.has(current.id)
      ) {
        announcedFinishIdsRef.current.add(current.id);
        playTimerFinishBeep();
      }
      setActiveSession(prev => {
        if (!prev || !prev.activeRestTimer) return prev;
        const res = pauseRestTimerState(prev.activeRestTimer, now);
        if (res.kind === 'noop') return prev;
        if (res.kind === 'completed') {
          return applyRestOutcomeToSession(prev, res.outcome, null);
        }
        return { ...prev, activeRestTimer: res.timer };
      });
      return;
    }

    setOrphanRestTimer(prev => {
      const res = pauseRestTimerState(prev, now);
      if (res.kind === 'noop') return prev;
      if (res.kind === 'completed') return null;
      return res.timer;
    });
  };

  const resumeRestTimer = () => {
    const now = Date.now();
    setNowMs(now);

    if (activeSessionRef.current) {
      setActiveSession(prev => {
        if (!prev || !prev.activeRestTimer) return prev;
        const resumed = resumeRestTimerState(prev.activeRestTimer, now);
        return { ...prev, activeRestTimer: resumed };
      });
      return;
    }

    setOrphanRestTimer(prev => resumeRestTimerState(prev, now));
  };

  const addTimeRestTimer = (extraSeconds: number) => {
    const now = Date.now();
    setNowMs(now);

    const current = activeSessionRef.current?.activeRestTimer ?? orphanRestTimerRef.current;
    if (current) {
      const preview = adjustRestTimerState(current, extraSeconds, now);
      if (
        preview.kind === 'completed' &&
        !suppressedBeepIdsRef.current.has(current.id) &&
        !announcedFinishIdsRef.current.has(current.id)
      ) {
        announcedFinishIdsRef.current.add(current.id);
        playTimerFinishBeep();
      }
    }

    if (activeSessionRef.current) {
      setActiveSession(prev => {
        if (!prev || !prev.activeRestTimer) return prev;
        const res = adjustRestTimerState(prev.activeRestTimer, extraSeconds, now);
        if (res.kind === 'noop') return prev;
        if (res.kind === 'completed') {
          return applyRestOutcomeToSession(prev, res.outcome, null);
        }
        return { ...prev, activeRestTimer: res.timer };
      });
      return;
    }

    setOrphanRestTimer(prev => {
      const res = adjustRestTimerState(prev, extraSeconds, now);
      if (res.kind === 'noop') return prev;
      if (res.kind === 'completed') return null;
      return res.timer;
    });
  };

  const stopRestTimer = () => {
    const now = Date.now();
    setNowMs(now);

    const currentId = activeSessionRef.current?.activeRestTimer?.id ?? orphanRestTimerRef.current?.id;
    if (currentId) {
      suppressedBeepIdsRef.current.add(currentId);
    }

    if (activeSessionRef.current) {
      setActiveSession(prev => {
        if (!prev || !prev.activeRestTimer) return prev;
        const outcome = buildClosureOutcomeForTimer(
          prev.activeRestTimer,
          now,
          INTERRUPTED_REST_MIN_RECORD_SEC
        );
        return applyRestOutcomeToSession(prev, outcome, null);
      });
      return;
    }

    setOrphanRestTimer(null);
  };

  // Routine management
  const updateRoutine = (updated: WorkoutRoutine) => {
    setRoutines(prev => prev.map(r => (r.id === updated.id ? updated : r)));
  };

  const addRoutine = (newRoutine: WorkoutRoutine) => {
    setRoutines(prev => [...prev, newRoutine]);
  };

  const deleteRoutine = (routineId: string) => {
    setRoutines(prev => prev.filter(r => r.id !== routineId));
  };

  const duplicateRoutine = (routineId: string): WorkoutRoutine | null => {
    const source = routines.find(r => r.id === routineId);
    if (!source) return null;
    const uid = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const copy: WorkoutRoutine = {
      ...source,
      id: `routine_copy_${uid}`,
      title: `${source.title} (Copia)`,
      superSets: source.superSets.map((p, idx) => ({
        ...p,
        id: `pair_${uid}_${idx}`,
        primary: { ...p.primary },
        secondary: { ...p.secondary }
      })),
      standaloneExercises: source.standaloneExercises
        ? source.standaloneExercises.map((ex, idx) => ({
            ...ex,
            id: `standalone_${uid}_${idx}`
          }))
        : undefined,
      metcon: source.metcon
        ? {
            ...source.metcon,
            id: `metcon_${uid}`,
            movements: source.metcon.movements.map(m => ({ ...m }))
          }
        : undefined,
      cardio: source.cardio ? { ...source.cardio } : undefined,
      rulesNotes: source.rulesNotes ? [...source.rulesNotes] : undefined
    };
    setRoutines(prev => [...prev, copy]);
    return copy;
  };

  const resetRoutinesToDefault = () => {
    setRoutines(DEFAULT_WEEKLY_ROUTINES);
  };

  const swapExerciseInRoutine = (
    routineId: string,
    pairId: string,
    role: 'primary' | 'secondary',
    newVariantId: string
  ) => {
    const newVariant = variants.find(v => v.id === newVariantId);
    if (!newVariant) return;

    setRoutines(prevRoutines =>
      prevRoutines.map(r => {
        if (r.id !== routineId) return r;
        const updatedPairs = r.superSets.map(pair => {
          if (pair.id !== pairId) return pair;
          if (role === 'primary') {
            return {
              ...pair,
              primary: {
                ...pair.primary,
                variantId: newVariant.id,
                label: newVariant.name
              }
            };
          } else {
            return {
              ...pair,
              secondary: {
                ...pair.secondary,
                variantId: newVariant.id,
                label: newVariant.name
              }
            };
          }
        });
        return { ...r, superSets: updatedPairs };
      })
    );
  };

  // Variant management
  const addVariant = (newVariantData: Omit<ExerciseVariant, 'id'>, initialWeightKg?: number): ExerciseVariant => {
    const id = `custom_${Date.now()}_${newVariantData.name.toLowerCase().replace(/[^a-z0-9]/g, '_')}`;
    const fullVariant: ExerciseVariant = {
      ...newVariantData,
      id
    };
    setVariants(prev => [...prev, fullVariant]);
    if (initialWeightKg !== undefined && initialWeightKg > 0) {
      recordExerciseSetWeight(id, initialWeightKg, 5, new Date().toISOString(), fullVariant.name);
    }
    return fullVariant;
  };

  const updateVariant = (updated: ExerciseVariant) => {
    setVariants(prev => prev.map(v => (v.id === updated.id ? updated : v)));
  };

  const getVariantById = (id: string) => {
    return variants.find(v => v.id === id);
  };

  const getVariantsForPattern = (pattern: string) => {
    return variants.filter(v => v.parentPattern === pattern);
  };

  const getWeightStatsForVariant = (variantId: string) => {
    return variantWeights[variantId];
  };

  const recordExerciseSetWeight = (
    variantId: string,
    weightKg: number,
    reps: number,
    dateIso = new Date().toISOString(),
    explicitVariantName?: string
  ) => {
    const variant = variants.find(v => v.id === variantId);
    const variantName = explicitVariantName || (variant ? variant.name : variantId);

    setVariantWeights(prev => {
      const existing = prev[variantId] || {
        variantId,
        variantName,
        maxWeightKg: 0,
        lastUsedWeightKg: 0,
        lastUsedReps: 0,
        lastTrainedDate: dateIso,
        progressionStreak: 0,
        history: []
      };

      const newMax = Math.max(existing.maxWeightKg, weightKg);
      const isTargetHit = reps >= 5;

      const setVol = getEffectiveSetVolumeKg(
        variant || variantName,
        weightKg,
        reps,
        userProfile,
        variant
      );

      return {
        ...prev,
        [variantId]: {
          ...existing,
          variantName,
          lastUsedWeightKg: weightKg,
          lastUsedReps: reps,
          lastTrainedDate: dateIso,
          maxWeightKg: newMax,
          progressionStreak: isTargetHit ? existing.progressionStreak + 1 : existing.progressionStreak,
          history: [
            {
              date: dateIso,
              sets: [{ weight: weightKg, reps, completed: true }],
              maxWeight: weightKg,
              volumeKg: setVol
            },
            ...existing.history.slice(0, 30) // keep last 30 entries
          ]
        }
      };
    });
  };

  // Reset all PRs, max loads and progression streaks to zero
  const resetAllPRs = () => {
    const timestamp = Date.now();
    setPrsResetAt(timestamp);
    const resetTsRes = safeSetJson(STORAGE_KEYS.PRS_RESET_AT, timestamp);
    if (!resetTsRes.ok) reportStorageError(resetTsRes.error.message);

    const resetMap: Record<string, ExerciseVariantStats> = {};
    variants.forEach(v => {
      resetMap[v.id] = {
        variantId: v.id,
        variantName: v.name,
        maxWeightKg: 0,
        lastUsedWeightKg: 0,
        lastUsedReps: 0,
        lastTrainedDate: new Date().toISOString().slice(0, 10),
        progressionStreak: 0,
        history: []
      };
    });
    setVariantWeights(resetMap);
    const resetWeightsRes = safeSetJson(STORAGE_KEYS.VARIANT_WEIGHTS, resetMap);
    if (!resetWeightsRes.ok) reportStorageError(resetWeightsRes.error.message);
  };

  // Robust lookup: Default exercise weight MUST start from the last recorded weight
  const getLastRecordedWeightForVariant = (variantId: string, variantName?: string): number => {
    // 1. Direct match in variantWeights
    if (variantWeights[variantId] && variantWeights[variantId].lastUsedWeightKg !== undefined && variantWeights[variantId].lastUsedWeightKg > 0) {
      return variantWeights[variantId].lastUsedWeightKg;
    }

    // 2. Name-based match in variantWeights (case-insensitive and trimmed)
    if (variantName) {
      const normName = variantName.toLowerCase().trim();
      const match = Object.values(variantWeights).find(
        s => s.variantName.toLowerCase().trim() === normName && s.lastUsedWeightKg > 0
      );
      if (match) return match.lastUsedWeightKg;
    }

    // 3. Search backwards through all sessionLogs (chronologically most recent, after any PR reset)
    for (const session of sessionLogs) {
      if (!session.exerciseLogs) continue;
      const sTime = session.startTime || new Date(session.date).getTime();
      if (prsResetAt && sTime < prsResetAt) continue;

      for (const ex of session.exerciseLogs) {
        const isIdMatch = ex.variantId === variantId;
        const isNameMatch = variantName && ex.variantName.toLowerCase().trim() === variantName.toLowerCase().trim();
        if (isIdMatch || isNameMatch) {
          // Completed sets with positive weight
          const completedWithWeight = ex.sets.filter(s => s.completed && (s.actualWeight || 0) > 0);
          if (completedWithWeight.length > 0) {
            return completedWithWeight[completedWithWeight.length - 1].actualWeight;
          }
          // Any set with positive actualWeight
          const anySetWithWeight = ex.sets.slice().reverse().find(s => (s.actualWeight || 0) > 0);
          if (anySetWithWeight) {
            return anySetWithWeight.actualWeight;
          }
        }
      }
    }

    // 4. Default fallback: if PRs were explicitly reset to zero, return 0 (or empty barbell 20kg if barbell)
    const variant = variants.find(
      v => v.id === variantId || (variantName && v.name.toLowerCase().trim() === variantName.toLowerCase().trim())
    );
    if (prsResetAt) {
      return variant?.equipment === 'bilanciere' ? 20 : 0;
    }

    if (variant) {
      if (isBodyweightVariant(variant)) {
        return 0;
      }
      if (variant.category === 'fondamentale') {
        return variant.suggestedStepKg ? variant.suggestedStepKg * 20 : 50;
      }
      if (variant.category === 'braccia' || variant.equipment === 'manubri') {
        return 12;
      }
      if (variant.category === 'core') {
        return variant.equipment === 'cavi' ? 15 : 0;
      }
      return variant.suggestedStepKg ? variant.suggestedStepKg * 4 : 16;
    }

    return 20;
  };

  // Start workout from a routine
  const startWorkout = (routineId: string) => {
    const routine = routines.find(r => r.id === routineId);
    if (!routine) return;

    // Check if Friday volleyball is true and this is Saturday routine (Full body 3)
    const isSaturdayVolleyballReduction = routine.dayKey === 'sab' && playedVolleyballFriday;

    // Construct fresh exercise logs from superSets AND standaloneExercises
    const pairedLogs = routine.superSets.flatMap(pair => {
      // Default load starts strictly from the last recorded weight!
      let pTargetWeight = getLastRecordedWeightForVariant(pair.primary.variantId, pair.primary.label);
      let sTargetWeight = getLastRecordedWeightForVariant(pair.secondary.variantId, pair.secondary.label);

      // Apply volleyball Saturday reduction if enabled (from PDF: carichi più leggeri su hip thrust e goblet squat -20-25%)
      const pRounds = pair.targetRounds;
      if (isSaturdayVolleyballReduction) {
        if (pair.primary.variantId === 'hip_thrust' || pair.code === 'B1') {
          pTargetWeight = Math.round((pTargetWeight * 0.75) * 2) / 2;
        }
        if (pair.secondary.variantId === 'goblet_squat_pausa' || pair.code === 'B2') {
          sTargetWeight = Math.round((sTargetWeight * 0.75) * 2) / 2;
        }
      }

      // Generate sets
      const primarySets: SetEntry[] = Array.from({ length: pRounds }, (_, i) => ({
        setNumber: i + 1,
        targetWeight: pTargetWeight,
        actualWeight: pTargetWeight,
        targetReps: pair.primary.targetRepsNum,
        actualReps: pair.primary.targetRepsNum,
        completed: false
      }));

      const secondarySets: SetEntry[] = Array.from({ length: pRounds }, (_, i) => ({
        setNumber: i + 1,
        targetWeight: sTargetWeight,
        actualWeight: sTargetWeight,
        targetReps: pair.secondary.targetRepsNum,
        actualReps: pair.secondary.targetRepsNum,
        completed: false
      }));

      return [
        {
          variantId: pair.primary.variantId,
          variantName: pair.primary.label,
          isFondamentale: pair.primary.type === 'fondamentale',
          sets: primarySets
        },
        {
          variantId: pair.secondary.variantId,
          variantName: pair.secondary.label,
          isFondamentale: false,
          sets: secondarySets
        }
      ];
    });

    const standaloneLogs = (routine.standaloneExercises || []).map(block => {
      const targetWeight = getLastRecordedWeightForVariant(block.variantId, block.label);
      const sets: SetEntry[] = Array.from({ length: Math.max(1, block.targetSets) }, (_, i) => ({
        setNumber: i + 1,
        targetWeight,
        actualWeight: targetWeight,
        targetReps: block.targetRepsNum,
        actualReps: block.targetRepsNum,
        completed: false
      }));
      return {
        variantId: block.variantId,
        variantName: block.label,
        isFondamentale: block.category === 'fondamentale',
        isStandalone: true,
        sets,
        notes: block.notes
      };
    });

    const exerciseLogs = [...pairedLogs, ...standaloneLogs];

    const newSession: WorkoutSessionLog = {
      id: `session_${Date.now()}`,
      routineId: routine.id,
      routineTitle: `${routine.dayLabel} - ${routine.title}`,
      dayKey: routine.dayKey,
      date: new Date().toISOString(),
      startTime: Date.now(),
      durationSec: 0,
      completed: false,
      exerciseLogs,
      fatigueAdjustmentsApplied: isSaturdayVolleyballReduction,
      totalActualRestSec: 0,
      averageRestSec: 0,
      restPeriods: [],
      metconLog: routine.metcon
        ? {
            title: routine.metcon.title,
            type: routine.metcon.type || 'amrap',
            movements: routine.metcon.movements || [],
            roundsCompleted: 0,
            partialReps: 0,
            elapsedTimeSec: 0,
            sensations: routine.metcon.instructions || '',
            finishedBeforeCap: false,
            timeCapSec: routine.metcon.timeCapSec || routine.metcon.durationSec,
            targetRounds: routine.metcon.targetRounds,
            executionStatus: 'planned'
          }
        : undefined,
      cardioLog: routine.cardio
        ? {
            equipment: routine.cardio.equipment || 'vogatore',
            durationMin: routine.cardio.durationMin,
            distanceMeters: routine.cardio.distanceMeters || 0,
            caloriesKcal: routine.cardio.caloriesKcal || 0,
            sensations: '',
            executionStatus: 'planned'
          }
        : undefined
    };

    setOrphanRestTimer(null);
    setActiveSession(newSession);
  };

  const startMetconWorkout = (metcon: MetconResultLog, sessionTitle?: string) => {
    const nowMs = Date.now();
    const resolvedElapsed = resolveMetconElapsedSec(metcon, nowMs);
    const normalizedMetcon: MetconResultLog = {
      ...metcon,
      elapsedTimeSec: resolvedElapsed,
      activeTimerStartedAt: metcon.activeTimerStartedAt ? nowMs : undefined
    };
    const executionStatus: ActivityExecutionStatus =
      metcon.executionStatus === 'skipped'
        ? 'skipped'
        : resolveMetconExecutionStatus(normalizedMetcon, nowMs);

    const newSession: WorkoutSessionLog = {
      id: `session_${Date.now()}`,
      routineId: 'metcon_standalone',
      routineTitle: sessionTitle || `Metcon - ${metcon.title}`,
      date: new Date().toISOString(),
      startTime: Date.now(),
      durationSec: 0,
      completed: false,
      exerciseLogs: [],
      totalActualRestSec: 0,
      averageRestSec: 0,
      restPeriods: [],
      metconLog: {
        ...normalizedMetcon,
        executionStatus
      }
    };
    setOrphanRestTimer(null);
    setActiveSession(newSession);
  };

  const startCardioWorkout = (config: CardioSessionConfig) => {
    const durationEst = config.mode === 'steady'
      ? (config.targetDurationMin || 20)
      : Math.round(((config.intervals?.rounds || 8) * ((config.intervals?.workSec || 20) + (config.intervals?.restSec || 10))) / 60);

    const newSession: WorkoutSessionLog = {
      id: `session_${Date.now()}`,
      routineId: 'cardio_standalone',
      routineTitle: `Cardio: ${config.activityLabel}`,
      date: new Date().toISOString(),
      startTime: Date.now(),
      durationSec: 0,
      completed: false,
      exerciseLogs: [],
      totalActualRestSec: 0,
      averageRestSec: 0,
      restPeriods: [],
      cardioSessionConfig: config,
      cardioLog: {
        equipment: config.activity,
        durationMin: durationEst,
        caloriesKcal: config.targetCalories || 0,
        sensations: '',
        mode: config.mode,
        intervalsCompleted: 0,
        totalIntervals: config.mode === 'intervals' ? config.intervals?.rounds : undefined,
        executionStatus: 'planned'
      }
    };
    setOrphanRestTimer(null);
    setActiveSession(newSession);
  };

  const startEmptyWorkout = (initialTitle?: string) => {
    const weekdayList: { key: WorkoutRoutine['dayKey']; label: string }[] = [
      { key: 'dom', label: 'Domenica' },
      { key: 'lun', label: 'Lunedì' },
      { key: 'mar', label: 'Martedì' },
      { key: 'mer', label: 'Mercoledì' },
      { key: 'gio', label: 'Giovedì' },
      { key: 'ven', label: 'Venerdì' },
      { key: 'sab', label: 'Sabato' }
    ];
    const today = weekdayList[new Date().getDay()] || weekdayList[1];
    const cleanTitle = (initialTitle || '').trim() || `Scheda Libera · ${today.label}`;

    const newSession: WorkoutSessionLog = {
      id: `session_${Date.now()}`,
      routineId: 'custom_empty_session',
      routineTitle: cleanTitle,
      dayKey: today.key,
      date: new Date().toISOString(),
      startTime: Date.now(),
      durationSec: 0,
      completed: false,
      exerciseLogs: [],
      totalActualRestSec: 0,
      averageRestSec: 0,
      restPeriods: []
    };

    setOrphanRestTimer(null);
    setActiveSession(newSession);
  };

  const saveSessionAsRoutine = (
    session: WorkoutSessionLog,
    options?: { title?: string; dayKey?: WorkoutRoutine['dayKey'] }
  ): WorkoutRoutine => {
    const dayLabels: Record<WorkoutRoutine['dayKey'], string> = {
      lun: 'Lunedì',
      mar: 'Martedì',
      mer: 'Mercoledì',
      gio: 'Giovedì',
      ven: 'Venerdì',
      sab: 'Sabato',
      dom: 'Domenica'
    };
    const chosenDayKey: WorkoutRoutine['dayKey'] = options?.dayKey || session.dayKey || 'lun';
    const uid = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const pairLetters = ['A', 'B', 'C', 'D', 'E', 'F'];

    const pairedLogs = session.exerciseLogs.filter(ex => !ex.isStandalone);
    const standaloneLogs = session.exerciseLogs.filter(ex => ex.isStandalone);

    const superSets: SuperSetPair[] = [];
    for (let i = 0; i + 1 < pairedLogs.length; i += 2) {
      const pLog = pairedLogs[i];
      const sLog = pairedLogs[i + 1];
      const pIdx = Math.floor(i / 2);
      const code = pairLetters[pIdx] || `${pIdx + 1}`;
      const pReps = pLog.sets[0]?.actualReps || pLog.sets[0]?.targetReps || 5;
      const sReps = sLog.sets[0]?.actualReps || sLog.sets[0]?.targetReps || 10;
      const rounds = Math.max(1, pLog.sets.length, sLog.sets.length);

      superSets.push({
        id: `pair_${uid}_${pIdx}`,
        code,
        title: `Coppia ${code}`,
        targetRounds: rounds,
        restBetweenRoundsSec: 105,
        primary: {
          variantId: pLog.variantId,
          label: pLog.variantName,
          targetSets: rounds,
          targetReps: `${pReps}`,
          targetRepsNum: pReps,
          type: pLog.isFondamentale ? 'fondamentale' : 'braccia'
        },
        secondary: {
          variantId: sLog.variantId,
          label: sLog.variantName,
          targetSets: rounds,
          targetReps: `${sReps}`,
          targetRepsNum: sReps,
          type: 'metabolico'
        }
      });
    }

    // If an odd paired item somehow exists, preserve it as standalone
    const extraOddStandalone =
      pairedLogs.length % 2 === 1 ? [pairedLogs[pairedLogs.length - 1]] : [];

    const standaloneExercises = [...standaloneLogs, ...extraOddStandalone].map((ex, idx) => {
      const matchedVar = variants.find(v => v.id === ex.variantId);
      const reps = ex.sets[0]?.actualReps || ex.sets[0]?.targetReps || 10;
      return {
        id: `standalone_${uid}_${idx}`,
        variantId: ex.variantId,
        label: ex.variantName,
        targetSets: Math.max(1, ex.sets.length),
        targetReps: `${reps}`,
        targetRepsNum: reps,
        restBetweenSetsSec: ex.isFondamentale ? 120 : 90,
        category: matchedVar?.category || (ex.isFondamentale ? 'fondamentale' : 'accessorio'),
        notes: ex.notes
      };
    });

    const newRoutine: WorkoutRoutine = {
      id: `routine_live_${uid}`,
      title: (options?.title || session.routineTitle || 'Scheda Personalizzata').trim(),
      dayLabel: dayLabels[chosenDayKey],
      dayKey: chosenDayKey,
      orderCode:
        superSets.length > 0
          ? superSets.map(s => s.code).join(' - ')
          : standaloneExercises.length > 0
          ? `${standaloneExercises.length} Esercizi`
          : session.metconLog
          ? 'Metcon'
          : 'Libera',
      subtitle: 'Scheda personalizzata dal vivo',
      description: 'Creata e personalizzata durante la seduta di allenamento.',
      superSets,
      standaloneExercises: standaloneExercises.length > 0 ? standaloneExercises : undefined,
      metcon: session.metconLog
        ? {
            id: `metcon_${uid}`,
            title: session.metconLog.title,
            type: session.metconLog.type,
            durationSec: session.metconLog.timeCapSec || 600,
            targetRounds: session.metconLog.targetRounds,
            timeCapSec: session.metconLog.timeCapSec,
            movements: session.metconLog.movements.map(m => ({ ...m })),
            instructions: session.metconLog.sensations || ''
          }
        : undefined,
      cardio: session.cardioLog
        ? {
            title: 'Cardio',
            equipment: session.cardioLog.equipment || 'vogatore',
            durationMin: session.cardioLog.durationMin || 20,
            distanceMeters: session.cardioLog.distanceMeters,
            caloriesKcal: session.cardioLog.caloriesKcal,
            description: session.cardioLog.sensations || ''
          }
        : undefined
    };

    addRoutine(newRoutine);
    return newRoutine;
  };

  // --- GUIDED PROGRESSION PLAN ACTIONS ---
  const startProgressionPlan = ({
    approachId,
    daysPerWeek,
    durationWeeks,
    lifts
  }: {
    approachId: ProgressionApproachId;
    daysPerWeek: number;
    durationWeeks?: number;
    lifts: ProgressionLiftGoal[];
  }): ActiveProgressionPlan => {
    const program = getProgressionProgramById(approachId);
    const cleanDays = Math.min(3, Math.max(1, Math.round(daysPerWeek)));
    const cleanWeeks = Math.min(
      program.totalWeeks,
      Math.max(2, Math.round(durationWeeks ?? program.totalWeeks))
    );
    const sanitizedLifts: ProgressionLiftGoal[] = lifts.map(l => {
      const rawCurrent = Number.isFinite(l.current1RM) ? Math.max(0, l.current1RM) : 0;
      const rawTarget = Number.isFinite(l.target1RM) ? Math.max(0, l.target1RM) : 0;
      const safeCurrent =
        rawCurrent > 0
          ? rawCurrent
          : rawTarget > 0
          ? Math.max(5, Math.round(rawTarget * 0.9 * 2) / 2)
          : 20;
      const safeTarget = Math.max(safeCurrent, rawTarget);
      return {
        ...l,
        current1RM: safeCurrent,
        target1RM: safeTarget,
        stepKg: l.stepKg > 0 ? l.stepKg : 2.5,
        roundingMode: l.roundingMode || 'auto'
      };
    });

    const newPlan: ActiveProgressionPlan = {
      id: `prog_${Date.now()}`,
      approachId: program.id,
      approachName: program.name,
      startedAt: new Date().toISOString(),
      totalWeeks: cleanWeeks,
      daysPerWeek: cleanDays,
      currentWeek: 1,
      currentDayInWeek: 1,
      status: 'active',
      lifts: sanitizedLifts,
      completedSessions: []
    };
    setActiveProgression(newPlan);
    return newPlan;
  };

  const updateProgressionPlan = (
    updater: (prev: ActiveProgressionPlan) => ActiveProgressionPlan
  ) => {
    setActiveProgression(prev => (prev ? updater(prev) : null));
  };

  const stopProgressionPlan = () => {
    setActiveProgression(null);
  };

  const startProgressionSession = (
    overrideWeek?: number,
    overrideDay?: number,
    planOverride?: ActiveProgressionPlan
  ) => {
    const plan = planOverride || activeProgression;
    if (!plan || plan.lifts.length === 0) return;

    const program = getProgressionProgramById(plan.approachId);
    const weekNumber = Math.min(plan.totalWeeks, Math.max(1, overrideWeek ?? plan.currentWeek));
    const dayInWeek = Math.min(plan.daysPerWeek, Math.max(1, overrideDay ?? plan.currentDayInWeek));
    const week = getWeekPrescription(program, weekNumber);
    const day = getDayPrescription(week, dayInWeek);

    const exerciseLogs = plan.lifts.map(lift => {
      const liftVar = variants.find(v => v.id === lift.variantId);
      const rawSets = expandDayPrescriptionToSets(day, lift, week.weekNumber, plan.totalWeeks);
      const isBw = isBodyweightVariant(liftVar || { id: lift.variantId, name: lift.variantName });
      const bio = isBw ? getBodyweightBiomechanics(liftVar || lift.variantName, 0, userProfile) : null;

      const sets =
        isBw && bio
          ? rawSets.map(s => {
              const ballast = Math.max(
                0,
                roundToGymIncrement(s.targetWeight - bio.bodyMassMovedKg, lift.stepKg || 0.5)
              );
              const bwCue = `Tot ${s.targetWeight}kg (C.L. ~${Math.round(bio.bodyMassMovedKg)}kg${
                ballast > 0 ? ` + ${ballast}kg` : ''
              })`;
              return {
                ...s,
                targetWeight: ballast,
                actualWeight: ballast,
                setLabel: s.setLabel ? `${s.setLabel} · ${bwCue}` : bwCue
              };
            })
          : rawSets;

      return {
        variantId: lift.variantId,
        variantName: lift.variantName,
        isFondamentale: true,
        isStandalone: true,
        sets,
        notes: `${week.title} · ${day.label} (${week.methodTag}) — ${week.coachingNote}`
      };
    });

    const newSession: WorkoutSessionLog = {
      id: `session_${Date.now()}`,
      routineId: 'progression_session',
      routineTitle: `${program.shortName} · Sett. ${week.weekNumber} G${dayInWeek}`,
      date: new Date().toISOString(),
      startTime: Date.now(),
      durationSec: 0,
      completed: false,
      exerciseLogs,
      totalActualRestSec: 0,
      averageRestSec: 0,
      restPeriods: [],
      progressionMeta: {
        planId: plan.id,
        approachId: program.id,
        programName: program.name,
        weekNumber: week.weekNumber,
        totalWeeks: plan.totalWeeks,
        dayInWeek,
        daysPerWeek: plan.daysPerWeek,
        weekTitle: week.title,
        phase: week.phase,
        methodTag: week.methodTag,
        dayLabel: day.label,
        coachingNote: week.coachingNote,
        restSec: day.restSec
      }
    };

    setOrphanRestTimer(null);
    setActiveSession(newSession);
  };

  const applyMetconToRoutine = (routineId: string, metconConfig: MetconConfig) => {
    setRoutines(prev =>
      prev.map(r => (r.id === routineId ? { ...r, metcon: metconConfig } : r))
    );
  };

  const updateActiveSession = (updater: (prev: WorkoutSessionLog) => WorkoutSessionLog) => {
    setActiveSession(prev => (prev ? updater(prev) : null));
  };

  const finishWorkout = (
    heartRateData?: HeartRateSessionData,
    sessionOverrides?: Partial<WorkoutSessionLog>
  ) => {
    const currentActive = activeSessionRef.current;
    if (!currentActive) return;

    const now = Date.now();
    if (currentActive.activeRestTimer?.id) {
      suppressedBeepIdsRef.current.add(currentActive.activeRestTimer.id);
    }

    // 1. Finalizza prima l'eventuale recupero attivo o in pausa e rimuove activeRestTimer
    const finalizedSession = finalizeSessionRestForArchive(currentActive, now);
    const duration = Math.round((now - finalizedSession.startTime) / 1000);
    const finalAvgRest = (finalizedSession.restPeriods && finalizedSession.restPeriods.length > 0)
      ? Math.round((finalizedSession.totalActualRestSec || 0) / finalizedSession.restPeriods.length)
      : (finalizedSession.totalActualRestSec || 0);

    // 2. Costruisci lo snapshot definitivo soltanto dopo l'aggiornamento del recupero
    const mergedSession: WorkoutSessionLog = {
      ...finalizedSession,
      ...sessionOverrides,
      endTime: now,
      durationSec: sessionOverrides?.durationSec ?? duration,
      completed: true,
      totalActualRestSec: finalizedSession.totalActualRestSec || 0,
      averageRestSec: finalAvgRest,
      restPeriods: finalizedSession.restPeriods || [],
      heartRateData: heartRateData || sessionOverrides?.heartRateData || finalizedSession.heartRateData
    };
    let resolvedCardioLog = mergedSession.cardioLog;
    let liveCardioOnlyEstimate: ReturnType<typeof calculateSessionCalories> | undefined;
    if (
      mergedSession.cardioLiveState &&
      mergedSession.cardioLiveState.elapsedSec > 0 &&
      !sessionOverrides?.cardioLog
    ) {
      const finalLive = finalizeLiveCardioIntervals(mergedSession.cardioLiveState, now);
      const targetCompleted = isLiveCardioTargetCompleted(finalLive);
      const liveCardioEstimate = calculateSessionCalories(
        {
          ...mergedSession,
          routineId: 'cardio_standalone',
          durationSec: finalLive.elapsedSec,
          exerciseLogs: [],
          metconLog: undefined,
          cardioLog: undefined,
          cardioLiveState: finalLive
        },
        variants,
        userProfile
      );
      liveCardioOnlyEstimate = liveCardioEstimate;
      resolvedCardioLog = {
        equipment: finalLive.equipment,
        durationMin: Math.max(1, Math.round(finalLive.elapsedSec / 60)),
        caloriesKcal: liveCardioEstimate.totalKcal,
        distanceMeters:
          finalLive.distanceMeters && finalLive.distanceMeters > 0
            ? finalLive.distanceMeters
            : undefined,
        sensations: targetCompleted
          ? `Rilevazione cardio live completata (${Math.floor(finalLive.elapsedSec / 60)}m ${finalLive.elapsedSec % 60}s)`
          : `Rilevazione cardio live parziale (${Math.floor(finalLive.elapsedSec / 60)}m ${finalLive.elapsedSec % 60}s)`,
        mode: finalLive.mode,
        intervalsCompleted: finalLive.mode === 'intervals' ? finalLive.currentRound : undefined,
        totalIntervals: finalLive.mode === 'intervals' ? finalLive.intervals?.rounds : undefined,
        executionStatus: targetCompleted ? 'completed' : 'started'
      };
    } else if (
      resolvedCardioLog &&
      (resolvedCardioLog.executionStatus === 'planned' ||
        resolvedCardioLog.executionStatus === 'skipped')
    ) {
      resolvedCardioLog = undefined;
    }

    let resolvedMetconLog: MetconResultLog | undefined;
    if (mergedSession.metconLog) {
      const { activeTimerStartedAt: _removedTimerStartedAt, ...metconBase } =
        mergedSession.metconLog;
      const effectiveElapsed = resolveMetconElapsedSec(mergedSession.metconLog, now);
      const finalizedMetcon: MetconResultLog = {
        ...metconBase,
        elapsedTimeSec: effectiveElapsed
      };
      const resolvedStatus =
        mergedSession.metconLog.executionStatus === 'skipped'
          ? 'skipped'
          : resolveMetconExecutionStatus(finalizedMetcon, now);
      if (resolvedStatus !== 'planned' && resolvedStatus !== 'skipped') {
        resolvedMetconLog = {
          ...finalizedMetcon,
          executionStatus: resolvedStatus
        };
      }
    }

    const {
      activeRestTimer: _removedTimer,
      cardioLiveState: _removedCardioLive,
      ...baseSessionRaw
    } = mergedSession;
    const baseSession: WorkoutSessionLog = {
      ...baseSessionRaw,
      cardioLog: resolvedCardioLog,
      metconLog: resolvedMetconLog
    };

    const hasCompletedStrengthSets = baseSession.exerciseLogs.some(l =>
      l.sets.some(s => s.completed)
    );
    const hasPrecomputedCardioOnly = Boolean(
      !liveCardioOnlyEstimate &&
        !hasCompletedStrengthSets &&
        !resolvedMetconLog &&
        resolvedCardioLog &&
        resolvedCardioLog.executionStatus !== 'planned' &&
        resolvedCardioLog.executionStatus !== 'skipped' &&
        (resolvedCardioLog.caloriesKcal ?? 0) > 0 &&
        mergedSession.estimatedCaloriesKcal === resolvedCardioLog.caloriesKcal &&
        mergedSession.calorieSource
    );
    const calorieEstimate =
      liveCardioOnlyEstimate && !hasCompletedStrengthSets && !resolvedMetconLog
        ? liveCardioOnlyEstimate
        : hasPrecomputedCardioOnly
          ? {
              totalKcal: mergedSession.estimatedCaloriesKcal!,
              source: mergedSession.calorieSource!
            }
          : calculateSessionCalories(baseSession, variants, userProfile);
    const completedSession: WorkoutSessionLog = {
      ...baseSession,
      estimatedCaloriesKcal: sessionOverrides?.estimatedCaloriesKcal ?? calorieEstimate.totalKcal,
      calorieSource: sessionOverrides?.calorieSource ?? calorieEstimate.source
    };

    // Update weights tracking for each completed exercise
    const updatedWeights = { ...variantWeights };

    completedSession.exerciseLogs.forEach(log => {
      const completedSets = log.sets.filter(s => s.completed);
      if (completedSets.length > 0) {
        const matchedVar = variants.find(
          v => v.id === log.variantId || v.name.toLowerCase() === log.variantName.toLowerCase()
        );
        const maxSetWeight = Math.max(...completedSets.map(s => s.actualWeight || 0));
        const lastSet = completedSets[completedSets.length - 1];
        const existing = updatedWeights[log.variantId] || {
          variantId: log.variantId,
          variantName: log.variantName,
          maxWeightKg: 0,
          lastUsedWeightKg: 0,
          lastUsedReps: 0,
          lastTrainedDate: completedSession.date,
          progressionStreak: 0,
          history: []
        };

        const totalVol = completedSets.reduce(
          (sum, s) =>
            sum +
            getEffectiveSetVolumeKg(
              log,
              s.actualWeight || 0,
              s.actualReps || 0,
              userProfile,
              matchedVar
            ),
          0
        );

        updatedWeights[log.variantId] = {
          ...existing,
          variantName: log.variantName,
          lastUsedWeightKg: lastSet.actualWeight,
          lastUsedReps: lastSet.actualReps,
          lastTrainedDate: completedSession.date,
          maxWeightKg: Math.max(existing.maxWeightKg, maxSetWeight),
          progressionStreak: existing.progressionStreak + 1,
          history: [
            {
              date: completedSession.date,
              sets: completedSets.map(s => ({
                weight: s.actualWeight,
                reps: s.actualReps,
                completed: true
              })),
              maxWeight: maxSetWeight,
              volumeKg: totalVol
            },
            ...existing.history.slice(0, 30)
          ]
        };
      }
    });

    setVariantWeights(updatedWeights);

    // If this was a guided progression session, record adherence, update estimated 1RMs, and advance cursor
    if (
      completedSession.progressionMeta &&
      activeProgression &&
      activeProgression.id === completedSession.progressionMeta.planId
    ) {
      const meta = completedSession.progressionMeta;
      const liftsSummary: ProgressionLiftSessionSummary[] = completedSession.exerciseLogs.map(log => {
        const matchedVar = variants.find(
          v => v.id === log.variantId || v.name.toLowerCase() === log.variantName.toLowerCase()
        );
        const targetVol = log.sets.reduce(
          (sum, s) =>
            sum +
            getEffectiveSetVolumeKg(
              log,
              s.targetWeight || 0,
              s.targetReps || 0,
              userProfile,
              matchedVar
            ),
          0
        );
        const completedSets = log.sets.filter(s => s.completed);
        const actualVol = completedSets.reduce(
          (sum, s) =>
            sum +
            getEffectiveSetVolumeKg(
              log,
              s.actualWeight || 0,
              s.actualReps || 0,
              userProfile,
              matchedVar
            ),
          0
        );
        const targetRepsTotal = log.sets.reduce((sum, s) => sum + (s.targetReps || 0), 0);
        const actualRepsTotal = completedSets.reduce((sum, s) => sum + (s.actualReps || 0), 0);

        const adherencePct =
          targetVol > 0
            ? Math.round((actualVol / targetVol) * 100)
            : targetRepsTotal > 0
            ? Math.round((actualRepsTotal / targetRepsTotal) * 100)
            : 0;

        const bestEstimated1RM = completedSets.reduce((best, s) => {
          const est = matchedVar && isBodyweightVariant(matchedVar)
            ? estimateBodyweightAware1RM(matchedVar, s.actualWeight || 0, s.actualReps || 0, userProfile)
            : isBodyweightVariant({ id: log.variantId, name: log.variantName })
            ? estimateBodyweightAware1RM(log.variantName, s.actualWeight || 0, s.actualReps || 0, userProfile)
            : estimate1RM(s.actualWeight || 0, s.actualReps || 0);
          return Math.max(best, est);
        }, 0);

        return {
          variantId: log.variantId,
          variantName: log.variantName,
          targetVolumeKg: Math.round(targetVol),
          actualVolumeKg: Math.round(actualVol),
          completedSets: completedSets.length,
          totalSets: log.sets.length,
          adherencePct,
          bestEstimated1RM
        };
      });

      const overallAdherence =
        liftsSummary.length > 0
          ? Math.round(
              liftsSummary.reduce((sum, l) => sum + l.adherencePct, 0) / liftsSummary.length
            )
          : 100;

      const feedback =
        overallAdherence >= 103
          ? {
              date: completedSession.date,
              adherencePct: overallAdherence,
              tone: 'positive' as const,
              message: `Ottima risposta: hai chiuso al ${overallAdherence}% del volume previsto.`,
              suggestion: 'Puoi proseguire regolarmente o alzare il riferimento di +2,5 kg.'
            }
          : overallAdherence >= 90
          ? {
              date: completedSession.date,
              adherencePct: overallAdherence,
              tone: 'on_track' as const,
              message: `Seduta centrata in pieno target (${overallAdherence}% del previsto).`,
              suggestion: 'Adattamento coerente: passa alla prossima seduta del ciclo.'
            }
          : {
              date: completedSession.date,
              adherencePct: overallAdherence,
              tone: 'caution' as const,
              message: `Volume eseguito al ${overallAdherence}% del previsto.`,
              suggestion:
                'Possibile fatica accumulata: valuta di ripetere la seduta o ridurre il riferimento di -2,5 kg.'
            };

      setActiveProgression(prev => {
        if (!prev || prev.id !== meta.planId) return prev;

        const updatedLifts = prev.lifts.map(lift => {
          const match = liftsSummary.find(s => s.variantId === lift.variantId);
          if (match && match.bestEstimated1RM > 0) {
            return {
              ...lift,
              latestEstimated1RM: Math.max(lift.latestEstimated1RM || 0, match.bestEstimated1RM)
            };
          }
          return lift;
        });

        let nextWeek = prev.currentWeek;
        let nextDay = prev.currentDayInWeek;
        let nextStatus: 'active' | 'completed' = prev.status;

        // Advance cursor if user completed the current (or a further) scheduled slot
        const isCurrentOrAhead =
          meta.weekNumber > prev.currentWeek ||
          (meta.weekNumber === prev.currentWeek && meta.dayInWeek >= prev.currentDayInWeek);

        if (isCurrentOrAhead) {
          if (meta.dayInWeek < prev.daysPerWeek) {
            nextWeek = meta.weekNumber;
            nextDay = meta.dayInWeek + 1;
          } else if (meta.weekNumber < prev.totalWeeks) {
            nextWeek = meta.weekNumber + 1;
            nextDay = 1;
          } else {
            nextWeek = prev.totalWeeks;
            nextDay = prev.daysPerWeek;
            nextStatus = 'completed';
          }
        }

        const finalFeedback =
          nextStatus === 'completed'
            ? {
                date: completedSession.date,
                adherencePct: overallAdherence,
                tone: (overallAdherence >= 90 ? 'positive' : 'caution') as
                  | 'positive'
                  | 'on_track'
                  | 'caution',
                message: `Ciclo di ${prev.totalWeeks} settimane completato (${overallAdherence}% nell'ultima seduta).`,
                suggestion:
                  'La progressione ha raggiunto la settimana finale impostata: aggiorna i carichi e ricomincia un nuovo ciclo.'
              }
            : feedback;

        return {
          ...prev,
          lifts: updatedLifts,
          currentWeek: nextWeek,
          currentDayInWeek: nextDay,
          status: nextStatus,
          lastFeedback: finalFeedback,
          completedSessions: [
            {
              sessionId: completedSession.id,
              date: completedSession.date,
              weekNumber: meta.weekNumber,
              dayInWeek: meta.dayInWeek,
              adherencePct: overallAdherence,
              liftsSummary
            },
            ...prev.completedSessions
          ]
        };
      });
    }

    activeSessionRef.current = null;
    orphanRestTimerRef.current = null;
    setSessionLogs(prev => [completedSession, ...prev]);
    setActiveSession(null);
    setOrphanRestTimer(null);
  };

  const discardActiveWorkout = () => {
    const activeTimerId = activeSessionRef.current?.activeRestTimer?.id ?? orphanRestTimerRef.current?.id;
    if (activeTimerId) {
      suppressedBeepIdsRef.current.add(activeTimerId);
    }
    activeSessionRef.current = null;
    orphanRestTimerRef.current = null;
    setActiveSession(null);
    setOrphanRestTimer(null);
  };

  const deleteSessionLog = (id: string) => {
    setSessionLogs(prev => prev.filter(s => s.id !== id));
  };

  const createBackupExport = (): BackupExportResult => {
    return buildVersionedBackupExport({
      routines,
      variants,
      variantWeights,
      sessionLogs,
      activeSession,
      userProfile,
      preferences: {
        uiTheme: themeContext?.uiTheme || 'dark',
        playedVolleyballFriday,
        prsResetAt
      },
      progressions: {
        activeProgression
      }
    });
  };

  const prepareBackupImport = (jsonData: string): BackupValidationResult => {
    return validateAndParseBackup(jsonData, {
      userProfile,
      uiTheme: themeContext?.uiTheme || 'dark',
      playedVolleyballFriday,
      prsResetAt,
      activeSession,
      activeProgression
    });
  };

  const commitBackupImport = (payload: ValidatedBackupPayload): BackupRestoreResult => {
    const restoreRes = executeBackupRestore(payload);
    if (!restoreRes.ok) {
      reportStorageError(restoreRes.error);
      return restoreRes;
    }

    const { restoredData } = restoreRes;
    const preserved = new Set(payload.legacyPreservedFields ?? []);
    const keysToSkip = new Set<string>([
      STORAGE_KEYS.ROUTINES,
      STORAGE_KEYS.VARIANTS,
      STORAGE_KEYS.VARIANT_WEIGHTS,
      STORAGE_KEYS.SESSION_LOGS
    ]);

    if (!preserved.has('activeSession') && (restoredData.activeSession !== null || activeSession !== null)) {
      keysToSkip.add(STORAGE_KEYS.ACTIVE_SESSION);
    }
    if (
      !preserved.has('activeProgression') &&
      (restoredData.progressions.activeProgression !== null || activeProgression !== null)
    ) {
      keysToSkip.add(STORAGE_KEYS.ACTIVE_PROGRESSION);
    }
    skipSyncKeysRef.current = keysToSkip;

    setRoutines(restoredData.routines);
    setVariants(restoredData.variants);
    setVariantWeights(restoredData.variantWeights);
    setSessionLogs(restoredData.sessionLogs);
    if (!preserved.has('activeSession')) {
      const now = Date.now();
      const reconciled = reconcileSessionRestOnHydration(restoredData.activeSession, now);
      if (reconciled.session) {
        (reconciled.session.restPeriods || []).forEach(p => {
          if (p.restId) suppressedBeepIdsRef.current.add(p.restId);
        });
      }
      if (
        restoredData.activeSession?.activeRestTimer?.id &&
        !reconciled.session?.activeRestTimer
      ) {
        suppressedBeepIdsRef.current.add(restoredData.activeSession.activeRestTimer.id);
      }
      if (reconciled.didChange) {
        if (reconciled.session) {
          safeSetJson(STORAGE_KEYS.ACTIVE_SESSION, reconciled.session);
        } else {
          safeRemoveStorageItem(STORAGE_KEYS.ACTIVE_SESSION);
        }
      }
      activeSessionRef.current = reconciled.session;
      setActiveSession(reconciled.session);
      setOrphanRestTimer(null);
      setNowMs(now);
    }
    if (!preserved.has('activeProgression')) {
      setActiveProgression(restoredData.progressions.activeProgression);
    }
    if (!preserved.has('playedVolleyballFriday')) {
      setPlayedVolleyballFridayState(restoredData.preferences.playedVolleyballFriday);
    }
    if (!preserved.has('prsResetAt')) {
      setPrsResetAt(restoredData.preferences.prsResetAt);
    }
    if (!preserved.has('userProfile')) {
      setUserProfile(restoredData.userProfile);
    }
    if (!preserved.has('uiTheme')) {
      themeContext?.setUiTheme(restoredData.preferences.uiTheme);
    }
    setStorageWarning(null);
    themeContext?.clearThemeStorageError();

    return restoreRes;
  };

  const exportUserData = (): string => {
    const res = createBackupExport();
    if (!res.ok) {
      reportStorageError(res.error);
      return '';
    }
    return res.json;
  };

  const importUserData = (jsonData: string): boolean => {
    const prepared = prepareBackupImport(jsonData);
    if (!prepared.ok) {
      return false;
    }
    const committed = commitBackupImport(prepared.payload);
    return committed.ok;
  };

  const combinedStorageWarning = storageWarning || themeContext?.themeStorageError || null;

  return (
    <WorkoutContext.Provider
      value={{
        routines,
        variants,
        variantWeights,
        sessionLogs,
        activeSession,
        restTimer,
        playedVolleyballFriday,
        userProfile,
        updateUserProfile,
        activeProgression,
        updateRoutine,
        addRoutine,
        deleteRoutine,
        duplicateRoutine,
        resetRoutinesToDefault,
        swapExerciseInRoutine,
        addVariant,
        updateVariant,
        getVariantById,
        getVariantsForPattern,
        getWeightStatsForVariant,
        getLastRecordedWeightForVariant,
        recordExerciseSetWeight,
        resetAllPRs,
        startWorkout,
        startEmptyWorkout,
        startMetconWorkout,
        startCardioWorkout,
        saveSessionAsRoutine,
        applyMetconToRoutine,
        updateActiveSession,
        finishWorkout,
        discardActiveWorkout,
        deleteSessionLog,
        startRestTimer,
        pauseRestTimer,
        resumeRestTimer,
        addTimeRestTimer,
        stopRestTimer,
        recordActualRestPeriod,
        startProgressionPlan,
        updateProgressionPlan,
        stopProgressionPlan,
        startProgressionSession,
        setPlayedVolleyballFriday,
        storageWarning: combinedStorageWarning,
        dismissStorageWarning,
        exportUserData,
        importUserData,
        createBackupExport,
        prepareBackupImport,
        commitBackupImport
      }}
    >
      {children}
    </WorkoutContext.Provider>
  );
};

export const useWorkout = () => {
  const context = useContext(WorkoutContext);
  if (!context) {
    throw new Error('useWorkout must be used within a WorkoutProvider');
  }
  return context;
};

export const useOptionalWorkout = () => useContext(WorkoutContext);
