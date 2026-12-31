import React, { createContext, useContext, useState, useEffect, useRef, useMemo, useCallback, ReactNode } from 'react';
import {
  WorkoutRoutine,
  ExerciseLogItem,
  ExerciseVariant,
  WorkoutSessionLog,
  ExerciseVariantStats,
  VariantWeightHistoryEntry,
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
  TidowWeeklyDistribution,
  PersistedRestTimerState,
  MetconEquipmentToken,
  MetconEnvironmentRequirement,
  MetconUserInventory
} from '../types/workout';
import { DEFAULT_WEEKLY_ROUTINES } from '../data/defaultProgram';
import { INITIAL_EXERCISE_VARIANTS } from '../data/defaultVariants';
import {
  getProgressionProgramById,
  getWeekPrescription,
  resolveEffectiveDayPrescription,
  expandDayPrescriptionToSets
} from '../data/progressionPrograms';
import { playTimerFinishBeep, playShortBeep, playCountdownWarningBeep } from '../utils/audio';
import {
  getSavedUserProfile,
  saveUserProfile,
  calculateSessionCalories,
  finalizeLiveCardioIntervals,
  isLiveCardioTargetCompleted,
  getEffectiveMetconTimeCapSec,
  deriveMetconTimerOutcome,
  resolveMetconCompletionRecord,
  resolveMetconElapsedSec,
  resolveMetconExecutionStatus
} from '../utils/calorieCalculator';
import {
  TABATA_CYCLE_SEC,
  TABATA_WORK_SEC,
  getTabataTotalDurationSec,
  resolveEmomTimingForRuntime,
  resolveTabataTimingForRuntime,
  tryComputeTabataSnapshot
} from '../utils/metconTiming';
import {
  advanceIntervalStateByTime,
  buildIntervalExecutionPlan,
  createInitialIntervalExecutionState,
  hasIntervalExecutionProgress,
  startOrResumeIntervalState
} from '../utils/intervalEngine';
import type {
  MetconIntervalExecutionState,
  MetconIntervalSequenceSpec
} from '../types/metconDomain';
import {
  getEffectiveSetVolumeKg
} from '../utils/bodyweight';
import {
  classifyExerciseSemantics,
  estimateSemanticHistorical1RM,
  isBuiltInVariantId,
  resolveVariantForSemantics,
  stripArchivedMetadataForBuiltIn
} from '../utils/exerciseSemantics';
import {
  buildExerciseSemanticSnapshot,
  buildManualSemanticSnapshot
} from '../utils/semanticSnapshot';
import {
  getHistoryEntryTimestampMs,
  getLatestCompletedWeightFromSessions,
  rebuildVariantWeightsFromHistory,
  reconcileActiveProgressionAfterSessionDelete,
  toNonNegativeFiniteOrNull
} from '../utils/weightStats';
import {
  parseTemporalString,
  resolveHistoryEntryTemporalPoint,
  resolveLatestTemporalCandidate,
  TemporalSourceKind,
  toValidEpochMs
} from '../utils/temporal';
import {
  STORAGE_KEYS,
  StorageResult,
  safeGetStorageItem,
  safeRemoveStorageItem,
  safeSetJson
} from '../utils/storagePersistence';
import {
  OfficialMetconInventoryPresetId,
  createMetconInventoryFromPreset,
  createUnspecifiedMetconInventory,
  customizeMetconInventory
} from '../utils/metconInventory';
import {
  MetconInventoryReadResult,
  readPersistedMetconInventory,
  writePersistedMetconInventory
} from '../utils/metconInventoryStorage';
import {
  BackupExportResult,
  BackupRestoreResult,
  BackupValidationResult,
  ValidatedBackupPayload,
  createBackupExport as buildVersionedBackupExport,
  executeBackupRestore,
  resolveBackupDataForRestore,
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

function cloneIntervalSequence(
  seq?: MetconIntervalSequenceSpec
): MetconIntervalSequenceSpec | undefined {
  if (!seq) return undefined;
  return {
    ...seq,
    stations: seq.stations.map(st => ({
      ...st,
      movements: st.movements.map(m => ({ ...m }))
    }))
  };
}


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
  prsResetAt: number | null;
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
  addVariant: (newVariant: Omit<ExerciseVariant, 'id'>) => ExerciseVariant;
  updateVariant: (variant: ExerciseVariant) => boolean;
  updateCustomVariant: (variant: ExerciseVariant) => boolean;
  archiveVariant: (id: string) => boolean;
  restoreVariant: (id: string) => boolean;
  getVariantById: (id: string) => ExerciseVariant | undefined;
  getVariantsForPattern: (pattern: string) => ExerciseVariant[];
  
  // Weight & History Tracking
  getWeightStatsForVariant: (variantId: string) => ExerciseVariantStats | undefined;
  getLastRecordedWeightForVariant: (variantId: string, variantName?: string) => number;
  recordExerciseSetWeight: (
    variantId: string,
    weightKg: number | null | undefined,
    reps: number | null | undefined,
    dateIso?: string,
    explicitVariantName?: string
  ) => void;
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
    weeklyDistribution?: TidowWeeklyDistribution;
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

  // Metcon equipment & environment inventory
  metconInventory: MetconUserInventory;
  setMetconInventoryPreset: (
    presetId: OfficialMetconInventoryPresetId,
    nowMs?: number
  ) => StorageResult<MetconUserInventory>;
  updateMetconInventoryCustomization: (
    patch: {
      availableEquipment?: MetconEquipmentToken[];
      availableEnvironment?: MetconEnvironmentRequirement[];
    },
    nowMs?: number
  ) => StorageResult<MetconUserInventory>;
  resetMetconInventory: () => StorageResult<MetconUserInventory>;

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
  const [initialMetconInventoryRead] = useState<MetconInventoryReadResult>(() =>
    readPersistedMetconInventory()
  );
  const [storageWarning, setStorageWarning] = useState<string | null>(() =>
    initialMetconInventoryRead.hadAnomaly && initialMetconInventoryRead.anomalyMessage
      ? initialMetconInventoryRead.anomalyMessage
      : null
  );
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
          let nextVariant = v;
          if ((v.id === 'leg_extension' || v.id === 'leg_curl') && v.equipment === 'corpo libero') {
            didMigrate = true;
            nextVariant = { ...v, equipment: 'cavi' as const };
          }
          if (
            isBuiltInVariantId(nextVariant.id) &&
            (nextVariant.isArchived !== undefined || nextVariant.archivedAt !== undefined)
          ) {
            didMigrate = true;
            nextVariant = stripArchivedMetadataForBuiltIn(nextVariant);
          }
          return nextVariant;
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

  // 3. Session Logs (initialized before variantWeights for deterministic hydration reconciliation)
  const [sessionLogs, setSessionLogs] = useState<WorkoutSessionLog[]>(() => {
    try {
      const readRes = safeGetStorageItem(STORAGE_KEYS.SESSION_LOGS);
      if (readRes.ok && readRes.value) return JSON.parse(readRes.value);
    } catch (e) {
      console.error('Failed to load session logs:', e);
    }
    return [];
  });

  // 4. PRs reset timestamp (initialized before variantWeights for reset-aware hydration)
  const [prsResetAt, setPrsResetAt] = useState<number | null>(() => {
    try {
      const readRes = safeGetStorageItem(STORAGE_KEYS.PRS_RESET_AT);
      return readRes.ok && readRes.value ? JSON.parse(readRes.value) : null;
    } catch {
      return null;
    }
  });

  // 5. Variant weight tracking state (clean install starts empty with no demo PRs;
  // reconciles stored aggregates against sessionLogs and prsResetAt on startup)
  const [variantWeights, setVariantWeights] = useState<Record<string, ExerciseVariantStats>>(() => {
    let parsedWeights: Record<string, ExerciseVariantStats> = {};
    try {
      const readRes = safeGetStorageItem(STORAGE_KEYS.VARIANT_WEIGHTS);
      if (readRes.ok && readRes.value) {
        parsedWeights = JSON.parse(readRes.value);
      }
    } catch (e) {
      console.error('Failed to load variant weights:', e);
      return {};
    }

    const storedEntries = Object.values(parsedWeights);
    const hasStoredWeights = storedEntries.length > 0;
    if (!hasStoredWeights && sessionLogs.length === 0) {
      return {};
    }

    const hasSessionEntriesWithoutSessionLogs =
      sessionLogs.length === 0 &&
      storedEntries.some(stat => (stat.history || []).some(h => h.source === 'session'));

    if (hasSessionEntriesWithoutSessionLogs) {
      return parsedWeights;
    }

    const reconciled = rebuildVariantWeightsFromHistory({
      sessionLogs,
      existingVariantWeights: parsedWeights,
      variants,
      userProfile,
      prsResetAt
    });

    if (!hasStoredWeights && Object.keys(reconciled).length === 0) {
      return {};
    }

    return reconciled;
  });

  // 6. Active Session (persisted so gym workout isn't lost on mobile refresh)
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

  // 7. Rest Timer (stato persistito dentro activeSession.activeRestTimer; fallback in-memory solo se nessuna sessione attiva)
  const [orphanRestTimer, setOrphanRestTimer] = useState<PersistedRestTimerState | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  // 8. Volleyball toggle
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

  // 8b. Metcon equipment & environment inventory (scrittura esplicita senza sync al mount)
  const [metconInventory, setMetconInventoryState] = useState<MetconUserInventory>(
    () => initialMetconInventoryRead.inventory
  );
  const metconInventoryRef = useRef<MetconUserInventory>(metconInventory);
  metconInventoryRef.current = metconInventory;

  const commitMetconInventoryChange = useCallback(
    (candidate: MetconUserInventory): StorageResult<MetconUserInventory> => {
      const writeRes = writePersistedMetconInventory(candidate);
      if (!writeRes.ok) {
        reportStorageError(writeRes.error.message);
        return writeRes;
      }
      metconInventoryRef.current = writeRes.value;
      setMetconInventoryState(writeRes.value);
      return writeRes;
    },
    [reportStorageError]
  );

  const setMetconInventoryPreset = useCallback(
    (
      presetId: OfficialMetconInventoryPresetId,
      nowMs?: number
    ): StorageResult<MetconUserInventory> => {
      const next = createMetconInventoryFromPreset(presetId, nowMs ?? Date.now());
      return commitMetconInventoryChange(next);
    },
    [commitMetconInventoryChange]
  );

  const updateMetconInventoryCustomization = useCallback(
    (
      patch: {
        availableEquipment?: MetconEquipmentToken[];
        availableEnvironment?: MetconEnvironmentRequirement[];
      },
      nowMs?: number
    ): StorageResult<MetconUserInventory> => {
      const next = customizeMetconInventory(
        metconInventoryRef.current,
        patch,
        nowMs ?? Date.now()
      );
      return commitMetconInventoryChange(next);
    },
    [commitMetconInventoryChange]
  );

  const resetMetconInventory = useCallback((): StorageResult<MetconUserInventory> => {
    return commitMetconInventoryChange(createUnspecifiedMetconInventory());
  }, [commitMetconInventoryChange]);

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
  const variantsRef = useRef<ExerciseVariant[]>(variants);
  variantsRef.current = variants;
  const variantWeightsRef = useRef<Record<string, ExerciseVariantStats>>(variantWeights);
  variantWeightsRef.current = variantWeights;
  const sessionLogsRef = useRef<WorkoutSessionLog[]>(sessionLogs);
  sessionLogsRef.current = sessionLogs;
  const activeProgressionRef = useRef<ActiveProgressionPlan | null>(activeProgression);
  activeProgressionRef.current = activeProgression;
  const prsResetAtRef = useRef<number | null>(prsResetAt);
  prsResetAtRef.current = prsResetAt;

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

  // Timer Metcon persistente in background basato su timestamp reale (nessuna scrittura su localStorage ad ogni secondo)
  const lastMetconCueRef = useRef<{ sessionId: string; elapsed: number } | null>(null);
  const activeMetconLog = activeSession?.metconLog;
  const activeMetconStartedAt = activeMetconLog?.activeTimerStartedAt;
  const activeMetconMovementsCount = activeMetconLog?.movements?.length ?? 0;

  useEffect(() => {
    if (!activeSession?.id || !activeMetconStartedAt) {
      lastMetconCueRef.current = null;
      return;
    }

    const syncMetconTimer = () => {
      const liveSession = activeSessionRef.current;
      const current = liveSession?.metconLog;
      if (!liveSession || !current || !current.activeTimerStartedAt) return;

      const emomRuntime =
        current.type === 'emom' ? resolveEmomTimingForRuntime(current) : null;
      if (current.type === 'emom' && emomRuntime && !emomRuntime.ok) {
        setActiveSession(prev => {
          if (!prev?.metconLog?.activeTimerStartedAt) return prev;
          return {
            ...prev,
            metconLog: {
              ...prev.metconLog,
              activeTimerStartedAt: undefined
            }
          };
        });
        return;
      }

      const tabataRuntime =
        current.type === 'tabata' ? resolveTabataTimingForRuntime(current) : null;
      if (current.type === 'tabata' && tabataRuntime && !tabataRuntime.ok) {
        setActiveSession(prev => {
          if (!prev?.metconLog?.activeTimerStartedAt) return prev;
          return {
            ...prev,
            metconLog: {
              ...prev.metconLog,
              activeTimerStartedAt: undefined
            }
          };
        });
        return;
      }

      const now = Date.now();
      const next = resolveMetconElapsedSec(current, now);

      if (current.type === 'interval') {
        const intervalPlanRes = current.intervalSequence
          ? buildIntervalExecutionPlan(current.intervalSequence)
          : null;
        if (!intervalPlanRes || !intervalPlanRes.ok) {
          setActiveSession(prev => {
            if (!prev?.metconLog?.activeTimerStartedAt) return prev;
            return {
              ...prev,
              metconLog: {
                ...prev.metconLog,
                activeTimerStartedAt: undefined
              }
            };
          });
          return;
        }
        const plan = intervalPlanRes.value;
        const baseState = current.intervalState ?? createInitialIntervalExecutionState(plan);
        const alignedBase =
          (baseState.phase === 'work' || baseState.phase === 'rest') && !baseState.phaseStartedAtMs
            ? { ...baseState, phaseStartedAtMs: current.activeTimerStartedAt }
            : baseState;
        const nextIntervalState = advanceIntervalStateByTime(plan, alignedBase, now);

        const prevCue = lastMetconCueRef.current;
        const prevElapsed =
          prevCue && prevCue.sessionId === liveSession.id
            ? prevCue.elapsed
            : Math.max(0, Math.round(current.elapsedTimeSec || 0));

        const transitionedStep =
          nextIntervalState.cursorIndex !== baseState.cursorIndex ||
          nextIntervalState.phase !== baseState.phase;

        if (transitionedStep) {
          lastMetconCueRef.current = { sessionId: liveSession.id, elapsed: next };
          if (
            nextIntervalState.phase === 'completed' ||
            nextIntervalState.phase === 'awaiting_prescription'
          ) {
            playTimerFinishBeep();
          } else if (nextIntervalState.phase === 'rest') {
            playShortBeep(520, 0.14);
          } else if (nextIntervalState.phase === 'work') {
            playShortBeep(1046, 0.15);
          }
        } else if (next > prevElapsed) {
          lastMetconCueRef.current = { sessionId: liveSession.id, elapsed: next };
          if (
            (nextIntervalState.phase === 'work' || nextIntervalState.phase === 'rest') &&
            nextIntervalState.phaseRemainingSec !== null &&
            nextIntervalState.phaseRemainingSec >= 1 &&
            nextIntervalState.phaseRemainingSec <= 3
          ) {
            playCountdownWarningBeep();
          }
        } else if (!prevCue || prevCue.sessionId !== liveSession.id) {
          lastMetconCueRef.current = { sessionId: liveSession.id, elapsed: next };
        }

        const shouldStopRunning =
          nextIntervalState.phase === 'awaiting_prescription' ||
          nextIntervalState.phase === 'completed';

        if (transitionedStep || shouldStopRunning || !current.intervalState) {
          setActiveSession(prev => {
            if (!prev?.metconLog || prev.metconLog.type !== 'interval' || !prev.metconLog.activeTimerStartedAt) {
              return prev;
            }
            const latestSeq = prev.metconLog.intervalSequence;
            const latestPlanRes = latestSeq ? buildIntervalExecutionPlan(latestSeq) : null;
            if (!latestPlanRes || !latestPlanRes.ok) {
              return {
                ...prev,
                metconLog: {
                  ...prev.metconLog,
                  activeTimerStartedAt: undefined
                }
              };
            }
            const prevBase =
              prev.metconLog.intervalState ?? createInitialIntervalExecutionState(latestPlanRes.value);
            const prevAligned =
              (prevBase.phase === 'work' || prevBase.phase === 'rest') && !prevBase.phaseStartedAtMs
                ? { ...prevBase, phaseStartedAtMs: prev.metconLog.activeTimerStartedAt }
                : prevBase;
            const latestNext = advanceIntervalStateByTime(latestPlanRes.value, prevAligned, now);
            const mustStop =
              latestNext.phase === 'awaiting_prescription' ||
              latestNext.phase === 'completed';
            const updatedMetcon: MetconResultLog = {
              ...prev.metconLog,
              intervalState: latestNext,
              ...(mustStop
                ? {
                    elapsedTimeSec: resolveMetconElapsedSec(prev.metconLog, now),
                    activeTimerStartedAt: undefined
                  }
                : {})
            };
            const nextStatus = resolveMetconExecutionStatus(updatedMetcon, now);
            const shouldUpdateCompletion =
              latestNext.phase === 'completed' || prev.metconLog.completionRecord !== undefined;
            return {
              ...prev,
              metconLog: {
                ...updatedMetcon,
                executionStatus: nextStatus,
                ...(shouldUpdateCompletion
                  ? { completionRecord: resolveMetconCompletionRecord(updatedMetcon, now) }
                  : {})
              }
            };
          });
        }
        return;
      }

      const capToReach =
        current.type === 'free' ? undefined : getEffectiveMetconTimeCapSec(current);

      const prevCue = lastMetconCueRef.current;
      const prevElapsed =
        prevCue && prevCue.sessionId === liveSession.id
          ? prevCue.elapsed
          : Math.max(0, Math.round(current.elapsedTimeSec || 0));

      if (next > prevElapsed) {
        lastMetconCueRef.current = { sessionId: liveSession.id, elapsed: next };

        if (current.type === 'amrap' && capToReach) {
          const remaining = capToReach - next;
          if (remaining <= 3 && remaining >= 1) {
            playCountdownWarningBeep();
          } else if (remaining <= 0) {
            playTimerFinishBeep();
          }
        } else if (current.type === 'emom' && emomRuntime?.ok) {
          const curIntervalSec = emomRuntime.value.intervalSec;
          const curTotalEmom = emomRuntime.value.totalDurationSec;
          const secInInterval = next % curIntervalSec;
          const remainingInInterval = (curIntervalSec - secInInterval) % curIntervalSec;
          if (remainingInInterval <= 3 && remainingInInterval >= 1) {
            playCountdownWarningBeep();
          } else if (secInInterval === 0 && next > 0 && next < curTotalEmom) {
            playShortBeep(1046, 0.15);
          }
          if (curTotalEmom > 0 && next >= curTotalEmom) {
            playTimerFinishBeep();
          }
        } else if (current.type === 'tabata' && tabataRuntime?.ok) {
          const tabataCap = capToReach ?? tabataRuntime.value.totalDurationSec;
          if (next >= tabataCap) {
            playTimerFinishBeep();
          } else {
            const snap = tryComputeTabataSnapshot(current, next);
            if (snap) {
              const secInCycle = next % TABATA_CYCLE_SEC;
              if (secInCycle === TABATA_WORK_SEC) {
                playShortBeep(520, 0.14);
              } else if (secInCycle === 0 && next > 0) {
                playShortBeep(1046, 0.15);
              } else if (snap.phaseRemainingSec >= 1 && snap.phaseRemainingSec <= 3) {
                playCountdownWarningBeep();
              }
            }
          }
        } else if (
          (current.type === 'rounds_cap' || current.type === 'for_time') &&
          capToReach &&
          next >= capToReach
        ) {
          playTimerFinishBeep();
        }
      } else if (!prevCue || prevCue.sessionId !== liveSession.id) {
        lastMetconCueRef.current = { sessionId: liveSession.id, elapsed: next };
      }

      if (capToReach && next >= capToReach) {
        setActiveSession(prev => {
          if (!prev || !prev.metconLog || !prev.metconLog.activeTimerStartedAt) {
            return prev;
          }
          const checkCap =
            prev.metconLog.type === 'free'
              ? undefined
              : getEffectiveMetconTimeCapSec(prev.metconLog);
          const checkElapsed = resolveMetconElapsedSec(prev.metconLog, now);
          if (!checkCap || checkElapsed < checkCap) return prev;
          const finalizedMetcon: MetconResultLog = {
            ...prev.metconLog,
            elapsedTimeSec: checkCap,
            activeTimerStartedAt: undefined,
            ...(prev.metconLog.type !== 'for_time' ? { finishedBeforeCap: false } : {})
          };
          return {
            ...prev,
            metconLog: {
              ...finalizedMetcon,
              executionStatus: resolveMetconExecutionStatus(finalizedMetcon, now),
              completionRecord: resolveMetconCompletionRecord(finalizedMetcon, now)
            }
          };
        });
      }
    };

    syncMetconTimer();
    const intervalId = window.setInterval(syncMetconTimer, 250);

    const handleVisibilityOrFocus = () => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        syncMetconTimer();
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
  }, [
    activeSession?.id,
    activeMetconStartedAt,
    activeMetconLog?.type,
    activeMetconLog?.timeCapSec,
    activeMetconLog?.targetRounds,
    activeMetconLog?.emomIntervalSec,
    activeMetconLog?.emomMode,
    activeMetconMovementsCount
  ]);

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
            movements: source.metcon.movements.map(m => ({ ...m })),
            ...(source.metcon.generationMetadata
              ? { generationMetadata: { ...source.metcon.generationMetadata } }
              : {})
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
    if (!newVariant || newVariant.isArchived) return;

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

  const sanitizeVariantOptionalFields = (
    incoming: Partial<ExerciseVariant>,
    fallbackStep?: number
  ): { suggestedStepKg?: number; notes?: string } => {
    const rawStep = incoming.suggestedStepKg;
    const validStep =
      typeof rawStep === 'number' && Number.isFinite(rawStep) && rawStep > 0
        ? rawStep
        : typeof fallbackStep === 'number' && Number.isFinite(fallbackStep) && fallbackStep > 0
        ? fallbackStep
        : undefined;
    const cleanNotes =
      typeof incoming.notes === 'string' && incoming.notes.trim().length > 0
        ? incoming.notes.trim()
        : undefined;
    return {
      ...(validStep !== undefined ? { suggestedStepKg: validStep } : {}),
      ...(cleanNotes !== undefined ? { notes: cleanNotes } : {})
    };
  };

  // Variant management: custom-only create/edit/archive/restore; never creates synthetic history/PRs
  const addVariant = (newVariantData: Omit<ExerciseVariant, 'id'>): ExerciseVariant => {
    const {
      isArchived: _ignoredArchived,
      archivedAt: _ignoredArchivedAt,
      notes: rawNotes,
      suggestedStepKg: rawStep,
      ...restInput
    } = newVariantData as ExerciseVariant;

    const cleanName = (restInput.name || '').trim().slice(0, 80) || 'Esercizio personalizzato';
    const existingIds = new Set(variantsRef.current.map(v => v.id));
    const slug =
      cleanName
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '_')
        .replace(/_+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 32) || 'exercise';

    let id = '';
    for (let attempt = 0; attempt < 12; attempt += 1) {
      const randomPart = Math.random().toString(36).slice(2, 7);
      const candidate = `custom_${Date.now()}_${randomPart}_${slug}`;
      if (!existingIds.has(candidate) && !isBuiltInVariantId(candidate)) {
        id = candidate;
        break;
      }
    }
    if (!id) {
      id = `custom_${Date.now()}_${Math.random().toString(36).slice(2, 10)}_${variantsRef.current.length}`;
    }

    const optFields = sanitizeVariantOptionalFields({
      suggestedStepKg: rawStep,
      notes: rawNotes
    });

    const fullVariant: ExerciseVariant = {
      ...restInput,
      id,
      name: cleanName,
      isDefaultInPdf: Boolean(restInput.isDefaultInPdf),
      ...optFields
    };

    const next = [...variantsRef.current, fullVariant];
    variantsRef.current = next;
    setVariants(next);
    return fullVariant;
  };

  const VALID_VARIANT_DEFAULT_UNITS = new Set<ExerciseVariant['defaultUnit']>([
    'kg',
    'kg_lato',
    'ripetizioni',
    'secondi',
    'metri',
    'calorie'
  ]);

  const statsEntryHasRecordedHistory = (
    stats: ExerciseVariantStats | undefined
  ): boolean => {
    if (!stats || typeof stats !== 'object') return true;
    if (!Array.isArray(stats.history)) return true;
    if (stats.history.length > 0) return true;
    if (typeof stats.maxWeightKg === 'number' && Number.isFinite(stats.maxWeightKg) && stats.maxWeightKg >= 0) {
      return true;
    }
    if (stats.lastUsedWeightKg !== null && stats.lastUsedWeightKg !== undefined) return true;
    if (stats.lastUsedReps !== null && stats.lastUsedReps !== undefined) return true;
    if (typeof stats.lastTrainedDate === 'string' && stats.lastTrainedDate.trim().length > 0) {
      return true;
    }
    return false;
  };

  const hasVariantRecordedHistoryInDomain = (variant: ExerciseVariant): boolean => {
    if (!variant || typeof variant.id !== 'string' || !variant.id.trim()) return true;
    if (
      typeof variant.defaultUnit !== 'string' ||
      !VALID_VARIANT_DEFAULT_UNITS.has(variant.defaultUnit)
    ) {
      return true;
    }

    const cleanName = typeof variant.name === 'string' ? variant.name.trim().toLowerCase() : '';

    const weightsMap = variantWeightsRef.current;
    if (!weightsMap || typeof weightsMap !== 'object' || Array.isArray(weightsMap)) {
      return true;
    }
    const directStats = weightsMap[variant.id];
    if (directStats !== undefined && statsEntryHasRecordedHistory(directStats)) {
      return true;
    }
    for (const entry of Object.values(weightsMap)) {
      if (!entry || typeof entry !== 'object') return true;
      const entryIdMatch = entry.variantId === variant.id;
      const entryNameMatch =
        Boolean(cleanName) &&
        typeof entry.variantName === 'string' &&
        entry.variantName.trim().toLowerCase() === cleanName;
      if ((entryIdMatch || entryNameMatch) && statsEntryHasRecordedHistory(entry)) {
        return true;
      }
    }

    const sessions = sessionLogsRef.current;
    if (!Array.isArray(sessions)) return true;
    for (const sess of sessions) {
      if (!sess || !Array.isArray(sess.exerciseLogs)) return true;
      const matchedInSession = sess.exerciseLogs.some(
        log =>
          log &&
          (log.variantId === variant.id ||
            (Boolean(cleanName) &&
              typeof log.variantName === 'string' &&
              log.variantName.trim().toLowerCase() === cleanName))
      );
      if (matchedInSession) return true;
    }

    const currentActive = activeSessionRef.current;
    if (currentActive !== null) {
      if (typeof currentActive !== 'object' || !Array.isArray(currentActive.exerciseLogs)) {
        return true;
      }
      const matchedInActive = currentActive.exerciseLogs.some(
        log =>
          log &&
          (log.variantId === variant.id ||
            (Boolean(cleanName) &&
              typeof log.variantName === 'string' &&
              log.variantName.trim().toLowerCase() === cleanName))
      );
      if (matchedInActive) return true;
    }

    return false;
  };

  const applyGuardedVariantUpdate = (
    updated: ExerciseVariant,
    rejectBuiltIn: boolean
  ): boolean => {
    if (!updated || typeof updated.id !== 'string' || !updated.id.trim()) return false;
    if (rejectBuiltIn && isBuiltInVariantId(updated.id)) return false;

    const existing = variantsRef.current.find(v => v.id === updated.id);
    if (!existing) return false;

    const {
      isArchived: _incomingArchived,
      archivedAt: _incomingArchivedAt,
      notes: rawNotes,
      suggestedStepKg: rawStep,
      ...restUpdated
    } = updated;

    const incomingDefaultUnit =
      'defaultUnit' in restUpdated ? restUpdated.defaultUnit : existing.defaultUnit;
    if (
      typeof incomingDefaultUnit !== 'string' ||
      !VALID_VARIANT_DEFAULT_UNITS.has(incomingDefaultUnit)
    ) {
      return false;
    }
    if (incomingDefaultUnit !== existing.defaultUnit && hasVariantRecordedHistoryInDomain(existing)) {
      return false;
    }

    const cleanName = (restUpdated.name || '').trim().slice(0, 80) || existing.name;
    const optFields = sanitizeVariantOptionalFields(
      { suggestedStepKg: rawStep, notes: rawNotes },
      existing.suggestedStepKg
    );

    const baseMerged: ExerciseVariant = {
      ...existing,
      ...restUpdated,
      id: existing.id,
      name: cleanName,
      defaultUnit: incomingDefaultUnit
    };
    delete baseMerged.suggestedStepKg;
    delete baseMerged.notes;
    delete baseMerged.isArchived;
    delete baseMerged.archivedAt;

    const archivedPatch =
      !isBuiltInVariantId(existing.id) && existing.isArchived === true
        ? {
            isArchived: true as const,
            ...(typeof existing.archivedAt === 'number' && Number.isFinite(existing.archivedAt)
              ? { archivedAt: existing.archivedAt }
              : {})
          }
        : {};

    const finalVariant: ExerciseVariant = {
      ...baseMerged,
      ...optFields,
      ...archivedPatch
    };

    const next = variantsRef.current.map(v => (v.id === existing.id ? finalVariant : v));
    variantsRef.current = next;
    setVariants(next);
    return true;
  };

  const updateVariant = (updated: ExerciseVariant): boolean => {
    return applyGuardedVariantUpdate(updated, false);
  };

  const updateCustomVariant = (updated: ExerciseVariant): boolean => {
    return applyGuardedVariantUpdate(updated, true);
  };

  const archiveVariant = (id: string): boolean => {
    if (!id || isBuiltInVariantId(id)) return false;
    const existing = variantsRef.current.find(v => v.id === id);
    if (!existing) return false;
    if (existing.isArchived === true) return true;

    const now = Date.now();
    const next = variantsRef.current.map(v =>
      v.id === id ? { ...v, isArchived: true, archivedAt: now } : v
    );
    variantsRef.current = next;
    setVariants(next);
    return true;
  };

  const restoreVariant = (id: string): boolean => {
    if (!id || isBuiltInVariantId(id)) return false;
    const existing = variantsRef.current.find(v => v.id === id);
    if (!existing) return false;
    if (existing.isArchived !== true && existing.archivedAt === undefined) return true;

    const next = variantsRef.current.map(v => {
      if (v.id !== id) return v;
      const { isArchived: _removedArchived, archivedAt: _removedAt, ...activeVariant } = v;
      return activeVariant;
    });
    variantsRef.current = next;
    setVariants(next);
    return true;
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

  // Manual weight logging from Tracker only: provenance 'manual', never touches progressionStreak
  const recordExerciseSetWeight = (
    variantId: string,
    weightKg: number | null | undefined,
    reps: number | null | undefined,
    dateIso?: string,
    explicitVariantName?: string
  ) => {
    const prevMap = variantWeightsRef.current;
    const prevEntry = prevMap[variantId];
    const trimmedExplicitName = typeof explicitVariantName === 'string' ? explicitVariantName.trim() : '';
    const candidateName = trimmedExplicitName || undefined;
    const resolvedVariant = resolveVariantForSemantics(variantId, candidateName, variants, prevEntry);
    const variantName =
      trimmedExplicitName ||
      resolvedVariant?.name ||
      prevEntry?.variantName?.trim() ||
      variantId;
    const cleanWeight = toNonNegativeFiniteOrNull(weightKg);
    const rawReps = toNonNegativeFiniteOrNull(reps);
    const cleanReps = rawReps !== null ? Math.round(rawReps) : null;

    let resolvedTs: number | undefined;
    let resolvedDateIso: string;

    const parsedInputDate = parseTemporalString(dateIso);
    if (parsedInputDate.timestampMs !== null && typeof dateIso === 'string') {
      resolvedDateIso = dateIso.trim();
      // Calendar-only YYYY-MM-DD preserves daily precision without fabricating an instant timestampMs
      resolvedTs =
        parsedInputDate.precision === 'instant' ? parsedInputDate.timestampMs : undefined;
    } else {
      const clockNow = toValidEpochMs(Date.now()) ?? 1;
      const maxManualTs = (prevEntry?.history || []).reduce((max, h) => {
        if (h.source !== 'manual') return max;
        const ts = getHistoryEntryTimestampMs(h);
        return ts !== null && ts > max ? ts : max;
      }, 0);
      resolvedTs =
        maxManualTs >= clockNow && maxManualTs - clockNow < 1000 ? maxManualTs + 1 : clockNow;
      resolvedDateIso = new Date(resolvedTs).toISOString();
    }

    const manualSnapshot = buildManualSemanticSnapshot({
      variantId,
      variantName,
      resolvedVariant,
      weightKg: cleanWeight,
      reps: cleanReps,
      userProfile
    });
    const setVol = manualSnapshot.recordedVolumeKg;
    const volumeSemantics = manualSnapshot.volumeSemantics;

    const existingStats: ExerciseVariantStats = prevEntry || {
      variantId,
      variantName,
      maxWeightKg: null,
      lastUsedWeightKg: null,
      lastUsedReps: null,
      lastTrainedDate: resolvedDateIso,
      progressionStreak: 0,
      history: []
    };

    const manualEntry: VariantWeightHistoryEntry = {
      date: resolvedDateIso,
      sets: [{ weight: cleanWeight, reps: cleanReps, completed: true }],
      maxWeight: cleanWeight,
      volumeKg: setVol,
      ...(manualSnapshot.variantResolved && manualSnapshot.hasIncompleteVolumeData
        ? { hasIncompleteVolumeData: true }
        : {}),
      volumeSemantics,
      source: 'manual',
      ...(resolvedTs !== undefined ? { timestampMs: resolvedTs } : {}),
      manualSnapshot
    };

    const nextExistingMap: Record<string, ExerciseVariantStats> = {
      ...prevMap,
      [variantId]: {
        ...existingStats,
        variantName,
        history: [manualEntry, ...(existingStats.history || [])]
      }
    };

    const rebuiltMap = rebuildVariantWeightsFromHistory({
      sessionLogs: sessionLogsRef.current,
      existingVariantWeights: nextExistingMap,
      variants,
      userProfile,
      prsResetAt: prsResetAtRef.current
    });

    variantWeightsRef.current = rebuiltMap;
    setVariantWeights(rebuiltMap);
  };

  // Reset all PRs cleanly per H4: variantWeights = {}, prsResetAt = timestamp, sessionLogs untouched
  const resetAllPRs = () => {
    const timestamp = Date.now();
    prsResetAtRef.current = timestamp;
    variantWeightsRef.current = {};

    setPrsResetAt(timestamp);
    const resetTsRes = safeSetJson(STORAGE_KEYS.PRS_RESET_AT, timestamp);
    if (!resetTsRes.ok) reportStorageError(resetTsRes.error.message);

    setVariantWeights({});
    const resetWeightsRes = safeSetJson(STORAGE_KEYS.VARIANT_WEIGHTS, {});
    if (!resetWeightsRes.ok) reportStorageError(resetWeightsRes.error.message);
  };

  const hasUsableRecordedStats = (stats: ExerciseVariantStats | undefined): boolean => {
    if (!stats) return false;
    const history = stats.history || [];
    if (history.length > 0) {
      return history.some(entry => {
        if (prsResetAt !== null) {
          const ts = getHistoryEntryTimestampMs(entry);
          if (ts === null || ts < prsResetAt) return false;
        }
        return (entry.sets || []).some(
          s =>
            s.completed === true &&
            (toNonNegativeFiniteOrNull(s.weight) !== null ||
              toNonNegativeFiniteOrNull(s.reps) !== null)
        );
      });
    }
    if (prsResetAt !== null) return false;
    const maxW = toNonNegativeFiniteOrNull(stats.maxWeightKg);
    const lastW = toNonNegativeFiniteOrNull(stats.lastUsedWeightKg);
    const lastR = toNonNegativeFiniteOrNull(stats.lastUsedReps);
    return (
      Boolean(stats.lastTrainedDate?.trim()) &&
      ((lastR !== null && lastR > 0) ||
        (lastW !== null && lastW > 0) ||
        (maxW !== null && maxW > 0))
    );
  };

  const getActiveLastWeightFromStats = (stats: ExerciseVariantStats): number => {
    const history = stats.history || [];
    if (history.length > 0) {
      const weightedCandidates: Array<{
        weight: number;
        descriptor: {
          timestampMs: number | null;
          precision: 'instant' | 'date-only' | 'untimed';
          localDayOrdinal: number | null;
          sourceKind: TemporalSourceKind;
          sessionId?: string;
          rawDate: string;
          secondaryIdentityKey: string;
          contentTieKey: string;
        };
      }> = [];

      for (const entry of history) {
        const tp = resolveHistoryEntryTemporalPoint(entry);
        if (prsResetAt !== null && (tp.timestampMs === null || tp.timestampMs < prsResetAt)) {
          continue;
        }
        const validWeights = (entry.sets || [])
          .filter(s => s.completed === true)
          .map(s => toNonNegativeFiniteOrNull(s.weight))
          .filter((w): w is number => w !== null);
        if (validWeights.length === 0) continue;

        const lastWeight = validWeights[validWeights.length - 1];
        const sourceKind: TemporalSourceKind =
          entry.source === 'manual' ? 'manual' : entry.source === 'session' ? 'session' : 'legacy';

        weightedCandidates.push({
          weight: lastWeight,
          descriptor: {
            timestampMs: tp.timestampMs,
            precision: tp.precision,
            localDayOrdinal: tp.localDayOrdinal,
            sourceKind,
            sessionId: entry.sessionId,
            rawDate: entry.date || '',
            secondaryIdentityKey: stats.variantId || '',
            contentTieKey: `${lastWeight}|${entry.maxWeight ?? 'null'}|${entry.volumeKg ?? 'null'}|${(entry.sets || []).map(s => `${s.completed ? 1 : 0}:${s.weight ?? 'null'}:${s.reps ?? 'null'}`).join(',')}`
          }
        });
      }

      if (weightedCandidates.length > 0) {
        const recency = resolveLatestTemporalCandidate(weightedCandidates, {
          getDescriptor: c => c.descriptor,
          areValuesConcordant: (a, b) => a.weight === b.weight
        });
        if (recency.status === 'ambiguous') {
          return 0;
        }
        if (recency.winner !== null) {
          return Math.max(0, recency.winner.weight);
        }
      }
      return 0;
    }

    if (prsResetAt !== null) {
      return 0;
    }
    return Math.max(0, toNonNegativeFiniteOrNull(stats.lastUsedWeightKg) ?? 0);
  };

  // Lookup last recorded weight: respects prsResetAt, accepts 0 kg as valid, returns 0 if no real history
  const getLastRecordedWeightForVariant = (variantId: string, variantName?: string): number => {
    const directStats = variantWeights[variantId];
    if (hasUsableRecordedStats(directStats) && directStats) {
      return getActiveLastWeightFromStats(directStats);
    }

    if (variantName) {
      const targetVar = variants.find(v => v.id === variantId);
      if (targetVar) {
        const targetSem = classifyExerciseSemantics(targetVar);
        const normName = variantName.toLowerCase().trim();
        const match = Object.values(variantWeights).find(s => {
          if (s.variantName.toLowerCase().trim() !== normName || !hasUsableRecordedStats(s)) {
            return false;
          }
          const matchedVar = variants.find(v => v.id === s.variantId);
          if (!matchedVar) {
            return false;
          }
          const matchedSem = classifyExerciseSemantics(matchedVar);
          return (
            matchedSem.defaultUnit === targetSem.defaultUnit &&
            matchedSem.metricKind === targetSem.metricKind
          );
        });
        if (match) {
          return getActiveLastWeightFromStats(match);
        }
      }
    }

    const fromSessions = getLatestCompletedWeightFromSessions(
      sessionLogs,
      variantId,
      variantName,
      prsResetAt,
      variants
    );
    if (fromSessions.found) {
      return fromSessions.weight;
    }

    return 0;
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
        ? (() => {
            const mc = routine.metcon;
            const mcType = mc.type || 'amrap';
            const resolvedTimeCapSec =
              mcType === 'free'
                ? undefined
                : mcType === 'for_time'
                ? mc.timeCapSec && mc.timeCapSec > 0
                  ? mc.timeCapSec
                  : undefined
                : mcType === 'tabata'
                ? mc.timeCapSec && mc.timeCapSec > 0
                  ? mc.timeCapSec
                  : mc.targetRounds === undefined && mc.durationSec && mc.durationSec > 0
                  ? mc.durationSec
                  : undefined
                : mcType === 'interval'
                ? typeof mc.timeCapSec === 'number' &&
                  Number.isFinite(mc.timeCapSec) &&
                  mc.timeCapSec > 0
                  ? mc.timeCapSec
                  : undefined
                : mc.timeCapSec || mc.durationSec;
            const clonedIntervalSeq =
              mcType === 'interval' ? cloneIntervalSequence(mc.intervalSequence) : undefined;
            const intervalPlanRes = clonedIntervalSeq
              ? buildIntervalExecutionPlan(clonedIntervalSeq)
              : null;
            const initialIntervalState =
              intervalPlanRes?.ok ? createInitialIntervalExecutionState(intervalPlanRes.value) : undefined;
            return {
              title: mc.title,
              type: mcType,
              movements: (mc.movements || []).map(m => ({ ...m })),
              roundsCompleted: 0,
              partialReps: 0,
              elapsedTimeSec: 0,
              sensations: '',
              instructions: mc.instructions || undefined,
              finishedBeforeCap: false,
              timeCapSec: resolvedTimeCapSec,
              targetRounds: mcType === 'free' ? undefined : mc.targetRounds,
              emomIntervalSec: mcType === 'emom' ? mc.emomIntervalSec : undefined,
              ...(mcType === 'emom' && mc.emomMode !== undefined
                ? { emomMode: mc.emomMode }
                : {}),
              ...(clonedIntervalSeq ? { intervalSequence: clonedIntervalSeq } : {}),
              ...(initialIntervalState ? { intervalState: initialIntervalState } : {}),
              executionStatus: 'planned' as const,
              ...(mc.generationMetadata
                ? { generationMetadata: { ...mc.generationMetadata } }
                : {})
            };
          })()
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
    const clonedIntervalSeq =
      metcon.type === 'interval' ? cloneIntervalSequence(metcon.intervalSequence) : undefined;
    const intervalPlanRes = clonedIntervalSeq
      ? buildIntervalExecutionPlan(clonedIntervalSeq)
      : null;

    let resolvedIntervalState: MetconIntervalExecutionState | undefined = metcon.intervalState
      ? {
          ...metcon.intervalState,
          stationResults: metcon.intervalState.stationResults.map(s => ({ ...s }))
        }
      : undefined;

    let intervalCanRun = false;
    if (metcon.type === 'interval' && intervalPlanRes?.ok) {
      const baseState =
        resolvedIntervalState ?? createInitialIntervalExecutionState(intervalPlanRes.value);
      if (metcon.activeTimerStartedAt && (baseState.phase === 'work' || baseState.phase === 'rest')) {
        const synced = advanceIntervalStateByTime(
          intervalPlanRes.value,
          baseState.phaseStartedAtMs
            ? baseState
            : { ...baseState, phaseStartedAtMs: metcon.activeTimerStartedAt },
          nowMs
        );
        if (synced.phase === 'work' || synced.phase === 'rest') {
          resolvedIntervalState = startOrResumeIntervalState(intervalPlanRes.value, synced, nowMs);
          intervalCanRun = true;
        } else {
          resolvedIntervalState = synced;
          intervalCanRun = false;
        }
      } else {
        resolvedIntervalState = baseState;
        intervalCanRun = false;
      }
    }

    const canStartMetconTimer =
      (metcon.type !== 'emom' || resolveEmomTimingForRuntime(metcon).ok) &&
      (metcon.type !== 'tabata' || resolveTabataTimingForRuntime(metcon).ok) &&
      (metcon.type !== 'interval' || intervalCanRun);
    const resolvedElapsed = resolveMetconElapsedSec(metcon, nowMs);
    const normalizedMetcon: MetconResultLog = {
      ...metcon,
      movements: Array.isArray(metcon.movements)
        ? metcon.movements.map(m => ({ ...m }))
        : [],
      elapsedTimeSec: resolvedElapsed,
      activeTimerStartedAt:
        metcon.activeTimerStartedAt && canStartMetconTimer ? nowMs : undefined,
      ...(clonedIntervalSeq ? { intervalSequence: clonedIntervalSeq } : {}),
      ...(resolvedIntervalState ? { intervalState: resolvedIntervalState } : {}),
      ...(metcon.generationMetadata
        ? { generationMetadata: { ...metcon.generationMetadata } }
        : {}),
      ...(metcon.completionRecord
        ? {
            completionRecord: {
              ...metcon.completionRecord,
              ...(metcon.completionRecord.stationResults
                ? {
                    stationResults: metcon.completionRecord.stationResults.map(s => ({ ...s }))
                  }
                : {})
            }
          }
        : {})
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
    let validatedIntervalDurationSec: number | null = null;
    if (session.metconLog?.type === 'interval') {
      const m = session.metconLog;
      if (!m.intervalSequence) {
        throw new Error(
          'Impossibile salvare come scheda riutilizzabile: sequenza INTERVAL mancante. La sessione può rimanere nello storico, ma non può essere trasformata in una routine riutilizzabile finché la durata prescritta non è deterministica.'
        );
      }
      const intervalPlanRes = buildIntervalExecutionPlan(m.intervalSequence);
      if (!intervalPlanRes.ok) {
        const firstError = intervalPlanRes.errors[0] || 'sequenza INTERVAL non valida';
        throw new Error(
          `Impossibile salvare come scheda riutilizzabile (${firstError}). La sessione può rimanere nello storico, ma non può essere trasformata in una routine riutilizzabile finché la durata prescritta non è deterministica.`
        );
      }
      const summary = intervalPlanRes.value.durationSummary;
      if (
        summary.durationEvaluability !== 'evaluable' ||
        typeof summary.prescribedDurationSec !== 'number' ||
        !Number.isFinite(summary.prescribedDurationSec) ||
        summary.prescribedDurationSec <= 0
      ) {
        throw new Error(
          'Questa sessione INTERVAL non ha una durata prescritta deterministica: la sessione può rimanere nello storico, ma non può essere trasformata in una routine riutilizzabile finché la durata prescritta non è deterministica.'
        );
      }
      validatedIntervalDurationSec = summary.prescribedDurationSec;
    }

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
        ? (() => {
            const m = session.metconLog;
            const resolvedDurationSec =
              m.type === 'free'
                ? 0
                : m.type === 'for_time'
                ? m.timeCapSec && m.timeCapSec > 0
                  ? m.timeCapSec
                  : 0
                : m.type === 'tabata'
                ? getTabataTotalDurationSec(m) ?? 0
                : m.type === 'interval'
                ? (validatedIntervalDurationSec as number)
                : getEffectiveMetconTimeCapSec(m) ?? 0;
            const resolvedRoutineTimeCapSec =
              m.type === 'free'
                ? undefined
                : m.type === 'for_time' || m.type === 'interval'
                ? typeof m.timeCapSec === 'number' &&
                  Number.isFinite(m.timeCapSec) &&
                  m.timeCapSec > 0
                  ? m.timeCapSec
                  : undefined
                : m.timeCapSec;
            return {
              id: `metcon_${uid}`,
              title: m.title,
              type: m.type,
              durationSec: resolvedDurationSec,
              targetRounds: m.type === 'free' ? undefined : m.targetRounds,
              timeCapSec: resolvedRoutineTimeCapSec,
              emomIntervalSec: m.type === 'emom' ? m.emomIntervalSec : undefined,
              ...(m.type === 'emom' && m.emomMode !== undefined
                ? { emomMode: m.emomMode }
                : {}),
              ...(m.type === 'interval' && m.intervalSequence
                ? { intervalSequence: cloneIntervalSequence(m.intervalSequence) }
                : {}),
              movements: m.movements.map(mv => ({ ...mv })),
              instructions: m.instructions || '',
              ...(m.generationMetadata
                ? { generationMetadata: { ...m.generationMetadata } }
                : {})
            };
          })()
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
    weeklyDistribution,
    lifts
  }: {
    approachId: ProgressionApproachId;
    daysPerWeek: number;
    durationWeeks?: number;
    weeklyDistribution?: TidowWeeklyDistribution;
    lifts: ProgressionLiftGoal[];
  }): ActiveProgressionPlan => {
    const program = getProgressionProgramById(approachId);
    const cleanDays = Math.min(3, Math.max(1, Math.round(daysPerWeek)));
    const cleanWeeks = Math.min(
      program.totalWeeks,
      Math.max(2, Math.round(durationWeeks ?? program.totalWeeks))
    );
    if (
      program.id === 'tidow_distribuito' &&
      weeklyDistribution !== undefined &&
      weeklyDistribution !== 'uniform' &&
      weeklyDistribution !== 'two_same_third_light'
    ) {
      throw new RangeError(
        `Modalità di distribuzione settimanale Tidow non valida: ${String(weeklyDistribution)}`
      );
    }
    const sanitizedLifts: ProgressionLiftGoal[] = lifts.map(l => {
      const liftVar = resolveVariantForSemantics(l.variantId, l.variantName, variants);
      const liftSem = classifyExerciseSemantics(liftVar);
      const minBase = liftSem.defaultUnit === 'kg_lato' ? 1 : 5;
      const defaultBase = liftSem.defaultUnit === 'kg_lato' ? 10 : 20;
      const rawCurrent = Number.isFinite(l.current1RM) ? Math.max(0, l.current1RM) : 0;
      const rawTarget = Number.isFinite(l.target1RM) ? Math.max(0, l.target1RM) : 0;
      const safeCurrent =
        rawCurrent > 0
          ? rawCurrent
          : rawTarget > 0
          ? Math.max(minBase, Math.round(rawTarget * 0.9 * 2) / 2)
          : defaultBase;
      const safeTarget = Math.max(safeCurrent, rawTarget);
      return {
        ...l,
        current1RM: safeCurrent,
        target1RM: safeTarget,
        stepKg: l.stepKg > 0 ? l.stepKg : liftSem.defaultUnit === 'kg_lato' ? 2 : 2.5,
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
      ...(program.id === 'tidow_distribuito' && weeklyDistribution !== undefined
        ? { weeklyDistribution }
        : {}),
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
    const day = resolveEffectiveDayPrescription(
      program,
      week,
      dayInWeek,
      plan.daysPerWeek,
      plan.weeklyDistribution
    );

    const exerciseLogs = plan.lifts.map(lift => {
      const liftVar = resolveVariantForSemantics(lift.variantId, lift.variantName, variants);
      const liftSemantics = classifyExerciseSemantics(liftVar);
      const isNonEligibleLegacy = !liftSemantics.isProgressionEligible;

      if (isNonEligibleLegacy) {
        const fallbackWeight = getLastRecordedWeightForVariant(lift.variantId, lift.variantName);
        const defaultReps = day.blocks[0]?.reps || 5;
        const setCount = Math.max(
          1,
          day.blocks.reduce((sum, b) => sum + b.sets, 0)
        );
        const fallbackSets: SetEntry[] = Array.from({ length: setCount }, (_, i) => ({
          setNumber: i + 1,
          targetWeight: fallbackWeight,
          actualWeight: fallbackWeight,
          targetReps: defaultReps,
          actualReps: defaultReps,
          completed: false
        }));
        return {
          variantId: lift.variantId,
          variantName: lift.variantName,
          isFondamentale: liftVar?.category === 'fondamentale',
          isStandalone: true,
          sets: fallbackSets,
          notes: liftVar
            ? `${week.title} · ${day.label} — Esercizio legacy non idoneo a % 1RM`
            : `${week.title} · ${day.label} — Variante non risolta: nessuna % 1RM applicata`
        };
      }

      const sets = expandDayPrescriptionToSets(day, lift, week.weekNumber, plan.totalWeeks);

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
        ...(program.id === 'tidow_distribuito' && plan.weeklyDistribution !== undefined
          ? { weeklyDistribution: plan.weeklyDistribution }
          : {}),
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
    const clonedMetcon: MetconConfig = {
      ...metconConfig,
      movements: metconConfig.movements.map(m => ({ ...m })),
      ...(metconConfig.intervalSequence
        ? { intervalSequence: cloneIntervalSequence(metconConfig.intervalSequence) }
        : {}),
      ...(metconConfig.generationMetadata
        ? { generationMetadata: { ...metconConfig.generationMetadata } }
        : {})
    };
    setRoutines(prev =>
      prev.map(r => (r.id === routineId ? { ...r, metcon: clonedMetcon } : r))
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
      let finalizedIntervalState = mergedSession.metconLog.intervalState;
      if (mergedSession.metconLog.type === 'interval' && mergedSession.metconLog.intervalSequence) {
        const planRes = buildIntervalExecutionPlan(mergedSession.metconLog.intervalSequence);
        if (planRes.ok && finalizedIntervalState) {
          const syncedInterval = mergedSession.metconLog.activeTimerStartedAt
            ? advanceIntervalStateByTime(
                planRes.value,
                finalizedIntervalState.phaseStartedAtMs
                  ? finalizedIntervalState
                  : { ...finalizedIntervalState, phaseStartedAtMs: mergedSession.metconLog.activeTimerStartedAt },
                now
              )
            : finalizedIntervalState;
          const { phaseStartedAtMs: _removedPhaseStartedAt, ...intervalStateNoTransient } =
            syncedInterval;
          finalizedIntervalState = intervalStateNoTransient;
        }
      }
      const finalizedMetcon: MetconResultLog = {
        ...metconBase,
        elapsedTimeSec: effectiveElapsed,
        ...(finalizedIntervalState ? { intervalState: finalizedIntervalState } : {})
      };
      const resolvedStatus =
        mergedSession.metconLog.executionStatus === 'skipped'
          ? 'skipped'
          : resolveMetconExecutionStatus(finalizedMetcon, now);
      if (resolvedStatus !== 'planned' && resolvedStatus !== 'skipped') {
        const naturalOutcome = deriveMetconTimerOutcome(finalizedMetcon, now);
        const hasProgress =
          effectiveElapsed > 0 ||
          (finalizedMetcon.roundsCompleted || 0) > 0 ||
          (finalizedMetcon.partialReps || 0) > 0 ||
          hasIntervalExecutionProgress(finalizedMetcon.intervalState);
        const completionRecord = resolveMetconCompletionRecord(finalizedMetcon, now, {
          timerOutcomeOverride:
            hasProgress && naturalOutcome === 'running' ? 'interrupted' : naturalOutcome
        });
        resolvedMetconLog = {
          ...finalizedMetcon,
          executionStatus: resolvedStatus,
          completionRecord
        };
      }
    }

    const {
      activeRestTimer: _removedTimer,
      cardioLiveState: _removedCardioLive,
      ...baseSessionRaw
    } = mergedSession;
    const exerciseLogsWithSnapshots: ExerciseLogItem[] = (baseSessionRaw.exerciseLogs || []).map(
      item => ({
        ...item,
        semanticSnapshot: buildExerciseSemanticSnapshot({
          item,
          variants,
          userProfile
        })
      })
    );
    const baseSession: WorkoutSessionLog = {
      ...baseSessionRaw,
      exerciseLogs: exerciseLogsWithSnapshots,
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

    // Rebuild variantWeights deterministically at session finalization (source: 'session', D1/D2 rules)
    const nextSessionLogs = [completedSession, ...sessionLogsRef.current];
    const updatedWeights = rebuildVariantWeightsFromHistory({
      sessionLogs: nextSessionLogs,
      existingVariantWeights: variantWeightsRef.current,
      variants,
      userProfile,
      prsResetAt: prsResetAtRef.current
    });

    variantWeightsRef.current = updatedWeights;
    setVariantWeights(updatedWeights);

    // If this was a guided progression session, record adherence, update estimated 1RMs, and advance cursor
    if (
      completedSession.progressionMeta &&
      activeProgression &&
      activeProgression.id === completedSession.progressionMeta.planId
    ) {
      const meta = completedSession.progressionMeta;
      const liftsSummary: ProgressionLiftSessionSummary[] = completedSession.exerciseLogs.map(log => {
        const matchedVar = resolveVariantForSemantics(log.variantId, log.variantName, variants);
        const targetVol = log.sets.reduce((sum, s) => {
          const tw = toNonNegativeFiniteOrNull(s.targetWeight);
          const tr = toNonNegativeFiniteOrNull(s.targetReps);
          if (tw === null || tr === null) return sum;
          return sum + getEffectiveSetVolumeKg(log, tw, tr, userProfile, matchedVar);
        }, 0);
        const completedSets = log.sets.filter(s => s.completed);
        const actualVol = completedSets.reduce((sum, s) => {
          const aw = toNonNegativeFiniteOrNull(s.actualWeight);
          const ar = toNonNegativeFiniteOrNull(s.actualReps);
          if (aw === null || ar === null) return sum;
          return sum + getEffectiveSetVolumeKg(log, aw, ar, userProfile, matchedVar);
        }, 0);
        const targetRepsTotal = log.sets.reduce((sum, s) => {
          const tr = toNonNegativeFiniteOrNull(s.targetReps);
          return tr !== null ? sum + tr : sum;
        }, 0);
        const actualRepsTotal = completedSets.reduce((sum, s) => {
          const ar = toNonNegativeFiniteOrNull(s.actualReps);
          return ar !== null ? sum + ar : sum;
        }, 0);

        const adherencePct =
          targetVol > 0
            ? Math.round((actualVol / targetVol) * 100)
            : targetRepsTotal > 0
            ? Math.round((actualRepsTotal / targetRepsTotal) * 100)
            : 0;

        const logSemantics = classifyExerciseSemantics(matchedVar);
        const bestEstimated1RM = logSemantics.is1RmEligible
          ? completedSets.reduce((best, s) => {
              const aw = toNonNegativeFiniteOrNull(s.actualWeight);
              const ar = toNonNegativeFiniteOrNull(s.actualReps);
              if (aw === null || ar === null) return best;
              const est = estimateSemanticHistorical1RM(
                matchedVar,
                aw,
                ar,
                userProfile
              );
              return Math.max(best, est);
            }, 0)
          : 0;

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
          const liftVar = resolveVariantForSemantics(lift.variantId, lift.variantName, variants);
          if (!liftVar) {
            return lift;
          }
          const isEligibleFor1RM = classifyExerciseSemantics(liftVar).is1RmEligible;
          if (!isEligibleFor1RM) {
            if (lift.latestEstimated1RM !== undefined) {
              const { latestEstimated1RM: _removedEst, ...cleanLift } = lift;
              return cleanLift;
            }
            return lift;
          }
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
    sessionLogsRef.current = nextSessionLogs;
    setSessionLogs(nextSessionLogs);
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
    const nextSessionLogs = sessionLogsRef.current.filter(s => s.id !== id);
    const nextWeights = rebuildVariantWeightsFromHistory({
      sessionLogs: nextSessionLogs,
      existingVariantWeights: variantWeightsRef.current,
      variants,
      userProfile,
      prsResetAt: prsResetAtRef.current,
      deletedSessionIds: new Set([id])
    });
    const prevProgression = activeProgressionRef.current;
    const nextProgression = reconcileActiveProgressionAfterSessionDelete(prevProgression, id, variants);

    sessionLogsRef.current = nextSessionLogs;
    variantWeightsRef.current = nextWeights;
    activeProgressionRef.current = nextProgression;

    setSessionLogs(nextSessionLogs);
    setVariantWeights(nextWeights);
    if (nextProgression !== prevProgression) {
      setActiveProgression(nextProgression);
    }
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
        prsResetAt,
        metconInventory: metconInventoryRef.current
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
      metconInventory: metconInventoryRef.current,
      activeSession,
      activeProgression
    });
  };

  const commitBackupImport = (payload: ValidatedBackupPayload): BackupRestoreResult => {
    let reconciledPayload: ValidatedBackupPayload;
    try {
      const resolvedData = resolveBackupDataForRestore(payload);
      const reconciledWeights = rebuildVariantWeightsFromHistory({
        sessionLogs: resolvedData.sessionLogs,
        existingVariantWeights: resolvedData.variantWeights,
        variants: resolvedData.variants,
        userProfile: resolvedData.userProfile,
        prsResetAt: resolvedData.preferences.prsResetAt
      });
      reconciledPayload = {
        ...payload,
        backup: {
          ...payload.backup,
          data: {
            ...resolvedData,
            variantWeights: reconciledWeights
          }
        }
      };
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Errore durante la preparazione e riconciliazione del backup.';
      reportStorageError(message);
      return {
        ok: false,
        rolledBack: true,
        failedKey: STORAGE_KEYS.VARIANT_WEIGHTS,
        error: `Ripristino annullato prima della scrittura su storage: ${message}`,
        detail: {
          code: 'UNKNOWN_ERROR',
          key: STORAGE_KEYS.VARIANT_WEIGHTS,
          causeName: err instanceof Error ? err.name : undefined,
          message
        }
      };
    }

    const restoreRes = executeBackupRestore(reconciledPayload);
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

    variantsRef.current = restoredData.variants;
    variantWeightsRef.current = restoredData.variantWeights;
    sessionLogsRef.current = restoredData.sessionLogs;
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
      activeProgressionRef.current = restoredData.progressions.activeProgression;
      setActiveProgression(restoredData.progressions.activeProgression);
    }
    if (!preserved.has('playedVolleyballFriday')) {
      setPlayedVolleyballFridayState(restoredData.preferences.playedVolleyballFriday);
    }
    if (!preserved.has('prsResetAt')) {
      prsResetAtRef.current = restoredData.preferences.prsResetAt;
      setPrsResetAt(restoredData.preferences.prsResetAt);
    }
    if (!preserved.has('metconInventory')) {
      const nextInventory =
        restoredData.preferences.metconInventory ?? createUnspecifiedMetconInventory();
      metconInventoryRef.current = nextInventory;
      setMetconInventoryState(nextInventory);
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
        prsResetAt,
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
        updateCustomVariant,
        archiveVariant,
        restoreVariant,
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
        metconInventory,
        setMetconInventoryPreset,
        updateMetconInventoryCustomization,
        resetMetconInventory,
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
