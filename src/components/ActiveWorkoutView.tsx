import React, { useState, useEffect, useMemo } from 'react';
import { useWorkout } from '../context/WorkoutContext';
import { useHeartRate } from '../context/HeartRateContext';
import { useToast } from '../context/ToastContext';
import { ExercisePickerModal, StandaloneSetsPreset } from './ExercisePickerModal';
import { ExerciseFormModal, ExerciseFormPayload } from './ExerciseFormModal';
import { MetconWorkspaceModal } from './MetconWorkspaceModal';
import { MetconSection } from './MetconSection';
import { WarmupModal } from './WarmupModal';
import { HeartRateModal } from './HeartRateModal';
import { UserBiometricsModal } from './UserBiometricsModal';
import { WorkoutCardioSection } from './WorkoutCardioSection';
import { ConfirmDialog } from './ui/ConfirmDialog';
import {
  calculateCardioCalories,
  calculateSessionCalories,
  closeActiveIntervals,
  filterHeartRateSamplesToIntervals,
  finalizeLiveCardioIntervals,
  hasMetconExecutionProgress,
  isLiveCardioTargetCompleted,
  resolveMetconExecutionStatus
} from '../utils/calorieCalculator';
import {
  buildMetconResultPresentation,
  type MetconDisplayStatusTone
} from '../utils/metconResultPresentation';
import { isValidHeartRateBpm } from '../utils/heartRateZones';
import { evaluateProgression } from '../utils/progression';
import {
  getEffectiveRoundingStep,
  roundToGymIncrement,
  computeWorkingReferenceMax
} from '../data/progressionPrograms';
import {
  calculateHistoricalEpley1RM,
  getBestEstimated1RMFromStats
} from '../utils/weightStats';
import {
  classifyExerciseSemantics,
  getDefaultStepForUnit
} from '../utils/exerciseSemantics';
import { ActivityExecutionStatus, ExerciseVariant, MetconResultLog } from '../types/workout';
import { MUSCLE_GROUPS } from '../utils/muscleGroups';
import { getBodyweightBiomechanics } from '../utils/bodyweight';
import { getVariantSummaryMetrics } from '../utils/weightTrackingPresentation';
import { EditableNumberInput } from './EditableNumberInput';
import {
  clampNumericValue,
  getExerciseSetInputConstraints,
  stepNumericValue
} from '../utils/numericInputRules';
import {
  Play,
  Pause,
  Check,
  Timer,
  ArrowRightLeft,
  Flame,
  CheckCircle2,
  AlertTriangle,
  RotateCcw,
  Sparkles,
  Clock,
  Plus,
  Minus,
  Activity,
  Heart,
  ChevronRight,
  ChevronLeft,
  X,
  Layers,
  LayoutGrid,
  Dumbbell,
  Trash2,
  Trophy,
  TrendingUp,
  Target,
  Pencil
} from 'lucide-react';
import {
  playShortBeep,
  playTimerFinishBeep,
  playCountdownWarningBeep
} from '../utils/audio';

const FINISH_WEEKDAYS: { key: 'lun' | 'mar' | 'mer' | 'gio' | 'ven' | 'sab' | 'dom'; label: string }[] = [
  { key: 'lun', label: 'Lun' },
  { key: 'mar', label: 'Mar' },
  { key: 'mer', label: 'Mer' },
  { key: 'gio', label: 'Gio' },
  { key: 'ven', label: 'Ven' },
  { key: 'sab', label: 'Sab' },
  { key: 'dom', label: 'Dom' }
];

function getLeftInputUnitLabel(
  sem: ReturnType<typeof classifyExerciseSemantics>
): string {
  return sem.metricKind === 'med_ball_reps' || sem.metricKind === 'bodyweight_non_ponderable'
    ? 'kg'
    : sem.displayExternalUnit;
}

function formatWorkoutSetPreview(
  sem: ReturnType<typeof classifyExerciseSemantics>,
  weight: number | null | undefined,
  reps: number | null | undefined
): string {
  const w = typeof weight === 'number' && Number.isFinite(weight) ? weight : null;
  const r = typeof reps === 'number' && Number.isFinite(reps) ? reps : null;
  const repsSuffix = sem.isIsometric ? 's' : 'r';
  if (sem.metricKind === 'med_ball_reps' || sem.metricKind === 'bodyweight_non_ponderable') {
    if (sem.isMedBallReps && w !== null && w > 0) {
      return `${r ?? 0}${repsSuffix} · attrezzo ${w}kg`;
    }
    return `${r ?? 0}${repsSuffix}`;
  }
  return `${w ?? 0}${sem.displayExternalUnit} × ${r ?? 0}${repsSuffix}`;
}

export const ActiveWorkoutView: React.FC = () => {
  const {
    activeSession,
    activeProgression,
    updateActiveSession,
    finishWorkout,
    discardActiveWorkout,
    saveSessionAsRoutine,
    variants,
    variantWeights,
    sessionLogs,
    prsResetAt,
    startRestTimer,
    swapExerciseInRoutine,
    addVariant,
    restTimer,
    getLastRecordedWeightForVariant,
    userProfile
  } = useWorkout();
  const { showToast } = useToast();

  // All Hooks MUST be at the top of the component unconditionally
  const [showWarmupModal, setShowWarmupModal] = useState(false);

  const [selectedVariantModal, setSelectedVariantModal] = useState<{
    isOpen: boolean;
    exerciseIndex: number;
    currentVariantId: string;
    pattern: string;
    mode: 'swap' | 'add_standalone' | 'add_pair_1' | 'add_pair_2';
    pendingPrimaryId?: string;
    pendingPrimaryVariant?: ExerciseVariant;
  }>({
    isOpen: false,
    exerciseIndex: -1,
    currentVariantId: '',
    pattern: '',
    mode: 'swap'
  });
  const [showCreateCustomModal, setShowCreateCustomModal] = useState(false);
  const [createCustomPrefill, setCreateCustomPrefill] = useState('');

  const [confirmRemoveStandaloneIdx, setConfirmRemoveStandaloneIdx] = useState<number | null>(null);
  const [showMetconModal, setShowMetconModal] = useState(false);
  const [showFinishConfirm, setShowFinishConfirm] = useState(false);
  const [showDiscardConfirm, setShowDiscardConfirm] = useState(false);
  const [showHeartRateModal, setShowHeartRateModal] = useState(false);
  const [showBiometricsModal, setShowBiometricsModal] = useState(false);
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [saveAlsoAsRoutine, setSaveAlsoAsRoutine] = useState(false);
  const [saveRoutineTitle, setSaveRoutineTitle] = useState('');
  const [saveRoutineDayKey, setSaveRoutineDayKey] = useState<'lun' | 'mar' | 'mer' | 'gio' | 'ven' | 'sab' | 'dom'>('lun');

  // Heart Rate telemetry
  const {
    isConnected: isHrConnected,
    isConnecting: isHrConnecting,
    canReconnect: canHrReconnect,
    isSimulated: isHrSimulated,
    currentBpm,
    avgBpm,
    samples: hrSamples,
    deviceName: hrDeviceName,
    getSessionData: getHrSessionData,
    resetSessionData: resetHrSessionData
  } = useHeartRate();

  const validRealLiveSamples = useMemo(
    () =>
      !isHrSimulated
        ? hrSamples.filter(
            s =>
              Boolean(s) &&
              s.isSimulated !== true &&
              Number.isFinite(s.timestamp) &&
              isValidHeartRateBpm(s.bpm)
          )
        : [],
    [hrSamples, isHrSimulated]
  );

  // Active workout duration ticker
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  // In-session Live Cardio Detection ticker (keeps running across internal tabs)
  const cardioLiveStatus = activeSession?.cardioLiveState?.status;
  const cardioLiveEquipment = activeSession?.cardioLiveState?.equipment;
  useEffect(() => {
    if (cardioLiveStatus !== 'running') return;
    const timer = window.setInterval(() => {
      const tickMs = Date.now();
      updateActiveSession(prev => {
        const live = prev.cardioLiveState;
        if (!live || live.status !== 'running') return prev;
        const nextElapsed = live.elapsedSec + 1;
        const isolatedSamples = live.activeIntervals?.length
          ? filterHeartRateSamplesToIntervals(validRealLiveSamples, live.activeIntervals, tickMs)
          : validRealLiveSamples;
        const isolatedCardioBpm =
          isolatedSamples.length >= 2
            ? Math.round(
                isolatedSamples.reduce((sum, s) => sum + s.bpm, 0) / isolatedSamples.length
              )
            : undefined;
        const nextKcal = calculateCardioCalories(
          nextElapsed,
          isolatedCardioBpm,
          cardioLiveEquipment || live.equipment,
          userProfile
        );

        if (live.mode === 'intervals' && live.intervals) {
          const prevLeft = live.phaseSecondsLeft ?? live.intervals.workSec;
          if (prevLeft <= 4 && prevLeft > 1) {
            playCountdownWarningBeep();
          }
          if (prevLeft <= 1) {
            playTimerFinishBeep();
            const curPhase = live.phase || 'work';
            const curRound = live.currentRound || 1;
            if (curPhase === 'work') {
              return {
                ...prev,
                cardioLiveState: {
                  ...live,
                  elapsedSec: nextElapsed,
                  caloriesKcal: nextKcal,
                  phase: 'rest',
                  phaseSecondsLeft: live.intervals.restSec
                }
              };
            }
            if (curRound >= live.intervals.rounds) {
              return {
                ...prev,
                cardioLiveState: {
                  ...live,
                  status: 'completed',
                  elapsedSec: nextElapsed,
                  caloriesKcal: nextKcal,
                  phaseSecondsLeft: 0,
                  activeIntervals: closeActiveIntervals(live.activeIntervals, tickMs)
                }
              };
            }
            return {
              ...prev,
              cardioLiveState: {
                ...live,
                elapsedSec: nextElapsed,
                caloriesKcal: nextKcal,
                currentRound: curRound + 1,
                phase: 'work',
                phaseSecondsLeft: live.intervals.workSec
              }
            };
          }
          return {
            ...prev,
            cardioLiveState: {
              ...live,
              elapsedSec: nextElapsed,
              caloriesKcal: nextKcal,
              phaseSecondsLeft: prevLeft - 1
            }
          };
        }

        // Steady countdown / target duration completion
        const remainingAfterTick = live.targetDurationSec - nextElapsed;
        if (remainingAfterTick <= 3 && remainingAfterTick > 0) {
          playCountdownWarningBeep();
        }
        if (nextElapsed >= live.targetDurationSec) {
          playTimerFinishBeep();
          return {
            ...prev,
            cardioLiveState: {
              ...live,
              status: 'completed',
              elapsedSec: nextElapsed,
              caloriesKcal: nextKcal,
              activeIntervals: closeActiveIntervals(live.activeIntervals, tickMs)
            }
          };
        }

        return {
          ...prev,
          cardioLiveState: {
            ...live,
            elapsedSec: nextElapsed,
            caloriesKcal: nextKcal
          }
        };
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cardioLiveStatus, cardioLiveEquipment, validRealLiveSamples, userProfile]);

  // Navigation and round mode states
  const [activeTab, setActiveTab] = useState<string>(() => {
    if (!activeSession) return 'pair-0';
    const firstPairedIdx = activeSession.exerciseLogs.findIndex(e => !e.isStandalone);
    if (firstPairedIdx !== -1) return 'pair-0';
    const firstStandaloneIdx = activeSession.exerciseLogs.findIndex(e => e.isStandalone);
    if (firstStandaloneIdx !== -1) return `single-${firstStandaloneIdx}`;
    if (activeSession.metconLog) return 'metcon';
    if (activeSession.cardioLog || activeSession.cardioLiveState) return 'cardio';
    return 'pair-0';
  });
  const [pairActiveRound, setPairActiveRound] = useState<Record<number, number>>({});
  const [standaloneActiveSet, setStandaloneActiveSet] = useState<Record<number, number>>({});
  const [viewMode, setViewMode] = useState<'focus' | 'matrix'>('focus');
  const [showSecondaryDetails, setShowSecondaryDetails] = useState(false);
  const [showProgressionNote, setShowProgressionNote] = useState(false);

  const [lastLiveCardioEstimate, setLastLiveCardioEstimate] = useState<ReturnType<typeof calculateSessionCalories> | null>(null);

  const calorieEstimate = useMemo<ReturnType<typeof calculateSessionCalories>>(() => {
    if (!activeSession) {
      return {
        totalKcal: 0,
        strengthKcal: 0,
        metconKcal: 0,
        cardioKcal: 0,
        hrMeasuredKcal: 0,
        hrMonitoredSec: 0,
        completedSetsCount: 0,
        source: 'exercises'
      };
    }
    const hasStrengthSetsDone = activeSession.exerciseLogs.some(l => l.sets.some(s => s.completed));
    const hasMetconDone = Boolean(
      activeSession.metconLog &&
        activeSession.metconLog.executionStatus !== 'skipped' &&
        hasMetconExecutionProgress(activeSession.metconLog, now)
    );
    const isCardioOnlyExecuted =
      !activeSession.cardioLiveState &&
      Boolean(
        activeSession.cardioLog &&
          activeSession.cardioLog.executionStatus !== 'planned' &&
          activeSession.cardioLog.executionStatus !== 'skipped'
      ) &&
      !hasStrengthSetsDone &&
      !hasMetconDone;
    if (isCardioOnlyExecuted && lastLiveCardioEstimate) {
      return lastLiveCardioEstimate;
    }
    const precomputedKcal = activeSession.estimatedCaloriesKcal;
    const precomputedCardioKcal = activeSession.cardioLog?.caloriesKcal;
    const precomputedSource = activeSession.calorieSource;
    if (
      isCardioOnlyExecuted &&
      activeSession.cardioLog &&
      typeof precomputedCardioKcal === 'number' &&
      precomputedCardioKcal > 0 &&
      precomputedKcal === precomputedCardioKcal &&
      precomputedSource
    ) {
      return {
        totalKcal: precomputedKcal,
        strengthKcal: 0,
        metconKcal: 0,
        cardioKcal: precomputedCardioKcal,
        hrMeasuredKcal: precomputedSource === 'exercises' ? 0 : precomputedKcal,
        hrMonitoredSec:
          precomputedSource === 'exercises'
            ? 0
            : Math.max(0, (activeSession.cardioLog.durationMin || 0) * 60),
        avgBpmUsed: undefined,
        completedSetsCount: 0,
        source: precomputedSource
      };
    }
    return calculateSessionCalories(activeSession, variants, userProfile, {
      isConnected: isHrConnected,
      isSimulated: isHrSimulated,
      currentBpm: isHrSimulated ? null : currentBpm,
      avgBpm: isHrSimulated ? 0 : avgBpm,
      samples: hrSamples
    });
  }, [activeSession, variants, userProfile, isHrConnected, isHrSimulated, currentBpm, avgBpm, hrSamples, now, lastLiveCardioEstimate]);

  // Early return if no session
  if (!activeSession) return null;

  const progressionMeta = activeSession.progressionMeta;
  const isProgressionSession = Boolean(progressionMeta);
  const isCustomEmptySession = activeSession.routineId === 'custom_empty_session';

  const workoutDurationSec = Math.max(0, Math.floor((now - activeSession.startTime) / 1000));
  const formatSecs = (totalSec: number) => {
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
  };

  const currentRestRunningSec =
    restTimer.isRunning || restTimer.isPaused ? restTimer.elapsedSeconds : 0;
  const totalActualRestSec = (activeSession.totalActualRestSec || 0) + currentRestRunningSec;

  // Partition exercise logs cleanly: Super Set pairs vs Standalone single exercises
  const pairLetters = ['A', 'B', 'C', 'D', 'E', 'F'];
  const pairedIndices: number[] = [];
  const standaloneItems: { log: typeof activeSession.exerciseLogs[number]; logIndex: number }[] = [];

  activeSession.exerciseLogs.forEach((log, idx) => {
    if (log.isStandalone) {
      standaloneItems.push({ log, logIndex: idx });
    } else {
      pairedIndices.push(idx);
    }
  });

  const pairGroups: {
    pairIndex: number;
    pairCode: string;
    primaryLogIndex: number;
    secondaryLogIndex?: number;
    isSuperSet: boolean;
  }[] = [];

  for (let i = 0; i < pairedIndices.length; i += 2) {
    const pIdx = Math.floor(i / 2);
    pairGroups.push({
      pairIndex: pIdx + 1,
      pairCode: pairLetters[pIdx] || `${pIdx + 1}`,
      primaryLogIndex: pairedIndices[i],
      secondaryLogIndex: i + 1 < pairedIndices.length ? pairedIndices[i + 1] : undefined,
      isSuperSet: i + 1 < pairedIndices.length
    });
  }

  // Active pair data for selected tab
  const activePairIndex = activeTab.startsWith('pair-') ? parseInt(activeTab.replace('pair-', ''), 10) : 0;
  const currentPairGroup = pairGroups[activePairIndex] || pairGroups[0];

  // Active standalone item for selected single-* tab
  const activeStandaloneLogIdx = activeTab.startsWith('single-')
    ? parseInt(activeTab.replace('single-', ''), 10)
    : -1;
  const activeStandaloneItem =
    standaloneItems.find(item => item.logIndex === activeStandaloneLogIdx) || null;

  const primaryLog = currentPairGroup ? activeSession.exerciseLogs[currentPairGroup.primaryLogIndex] : null;
  const secondaryLog = currentPairGroup && currentPairGroup.secondaryLogIndex !== undefined
    ? activeSession.exerciseLogs[currentPairGroup.secondaryLogIndex]
    : null;

  const pVariant = primaryLog ? variants.find(v => v.id === primaryLog.variantId) : null;
  const sVariant = secondaryLog ? variants.find(v => v.id === secondaryLog.variantId) : null;

  const pProgression = pVariant && primaryLog
    ? evaluateProgression(pVariant, primaryLog.sets, primaryLog.sets[0]?.actualWeight || 0)
    : null;
  const sProgression = sVariant && secondaryLog
    ? evaluateProgression(sVariant, secondaryLog.sets, secondaryLog.sets[0]?.actualWeight || 0)
    : null;

  const maxRounds = primaryLog ? Math.max(primaryLog.sets.length, secondaryLog?.sets.length || 0) : 0;
  const currentRoundIdx = Math.min(Math.max(0, maxRounds - 1), Math.max(0, pairActiveRound[activePairIndex] ?? 0));

  const primarySet = primaryLog?.sets[currentRoundIdx] || primaryLog?.sets[0];
  const secondarySet = secondaryLog ? (secondaryLog.sets[currentRoundIdx] || secondaryLog.sets[0]) : null;

  const isCurrentRoundCompleted = primarySet?.completed && (!secondarySet || secondarySet.completed);
  const allRoundsInPairCompleted = primaryLog?.sets.every(s => s.completed) &&
    (!secondaryLog || secondaryLog.sets.every(s => s.completed));

  // Set modifier helpers - PURE state updates with side effects kept OUTSIDE
  const handleWeightChange = (exerciseIdx: number, setIdx: number, delta: number) => {
    playShortBeep(600, 0.04);
    updateActiveSession(prev => {
      const logs = [...prev.exerciseLogs];
      const tLog = logs[exerciseIdx];
      if (!tLog) return prev;
      const targetVariant =
        variants.find(v => v.id === tLog.variantId) || {
          id: tLog.variantId,
          name: tLog.variantName
        };
      const constraints = getExerciseSetInputConstraints({
        variant: targetVariant,
        isFondamentale: tLog.isFondamentale
      });
      const oldWeight = tLog.sets[setIdx]?.actualWeight ?? 0;
      const newWeight = stepNumericValue(oldWeight, delta, constraints.primary);
      const isProg = Boolean(prev.progressionMeta);
      const updatedSets = tLog.sets.map((s, idx) => {
        if (idx === setIdx) return { ...s, actualWeight: newWeight };
        if (!isProg && setIdx === 0 && !s.completed && s.actualWeight === oldWeight) {
          return { ...s, actualWeight: newWeight };
        }
        return s;
      });
      logs[exerciseIdx] = { ...tLog, sets: updatedSets };
      return { ...prev, exerciseLogs: logs };
    });
  };

  const handleSetInlineWeight = (exerciseIdx: number, setIdx: number, newWeight: number) => {
    updateActiveSession(prev => {
      const logs = [...prev.exerciseLogs];
      const tLog = logs[exerciseIdx];
      if (!tLog) return prev;
      const targetVariant =
        variants.find(v => v.id === tLog.variantId) || {
          id: tLog.variantId,
          name: tLog.variantName
        };
      const constraints = getExerciseSetInputConstraints({
        variant: targetVariant,
        isFondamentale: tLog.isFondamentale
      });
      const cleanWeight = clampNumericValue(newWeight, constraints.primary);
      const oldWeight = tLog.sets[setIdx]?.actualWeight ?? 0;
      const isProg = Boolean(prev.progressionMeta);
      const updatedSets = tLog.sets.map((s, idx) => {
        if (idx === setIdx) return { ...s, actualWeight: cleanWeight };
        if (!isProg && setIdx === 0 && !s.completed && s.actualWeight === oldWeight) {
          return { ...s, actualWeight: cleanWeight };
        }
        return s;
      });
      logs[exerciseIdx] = { ...tLog, sets: updatedSets };
      return { ...prev, exerciseLogs: logs };
    });
  };

  const handleRepsChange = (exerciseIdx: number, setIdx: number, delta: number) => {
    playShortBeep(700, 0.04);
    updateActiveSession(prev => {
      const logs = [...prev.exerciseLogs];
      const tLog = logs[exerciseIdx];
      if (!tLog || !tLog.sets[setIdx]) return prev;
      const targetVariant =
        variants.find(v => v.id === tLog.variantId) || {
          id: tLog.variantId,
          name: tLog.variantName
        };
      const constraints = getExerciseSetInputConstraints({
        variant: targetVariant,
        isFondamentale: tLog.isFondamentale
      });
      const sets = [...tLog.sets];
      const newReps = stepNumericValue(sets[setIdx].actualReps ?? 0, delta, constraints.secondary);
      sets[setIdx] = { ...sets[setIdx], actualReps: newReps };
      logs[exerciseIdx] = { ...tLog, sets };
      return { ...prev, exerciseLogs: logs };
    });
  };

  const handleSetInlineReps = (exerciseIdx: number, setIdx: number, newReps: number) => {
    updateActiveSession(prev => {
      const logs = [...prev.exerciseLogs];
      const tLog = logs[exerciseIdx];
      if (!tLog) return prev;
      const targetVariant =
        variants.find(v => v.id === tLog.variantId) || {
          id: tLog.variantId,
          name: tLog.variantName
        };
      const constraints = getExerciseSetInputConstraints({
        variant: targetVariant,
        isFondamentale: tLog.isFondamentale
      });
      const cleanReps = clampNumericValue(newReps, constraints.secondary);
      const updatedSets = tLog.sets.map((s, idx) =>
        idx === setIdx ? { ...s, actualReps: cleanReps } : s
      );
      logs[exerciseIdx] = { ...tLog, sets: updatedSets };
      return { ...prev, exerciseLogs: logs };
    });
  };

  const handleResetSetToPrescribed = (exerciseIdx: number, setIdx: number) => {
    playShortBeep(650, 0.04);
    updateActiveSession(prev => {
      const logs = [...prev.exerciseLogs];
      const tLog = { ...logs[exerciseIdx] };
      if (!tLog) return prev;
      tLog.sets = tLog.sets.map((s, idx) =>
        idx === setIdx
          ? { ...s, actualWeight: s.targetWeight, actualReps: s.targetReps }
          : s
      );
      logs[exerciseIdx] = tLog;
      return { ...prev, exerciseLogs: logs };
    });
  };

  const buildNextUpForPair = (pairIdx: number, completedRoundIdx: number): string => {
    const pg = pairGroups[pairIdx];
    if (!pg) return '';
    const pL = activeSession.exerciseLogs[pg.primaryLogIndex];
    const sL = pg.secondaryLogIndex !== undefined ? activeSession.exerciseLogs[pg.secondaryLogIndex] : null;
    const totalR = Math.max(pL?.sets.length || 0, sL?.sets.length || 0);

    if (completedRoundIdx + 1 < totalR && pL) {
      const nextR = completedRoundIdx + 1;
      const pN = pL.sets[nextR];
      const sN = sL?.sets[nextR];
      const pVarMatch = variants.find(v => v.id === pL.variantId);
      const sVarMatch = sL ? variants.find(v => v.id === sL.variantId) : null;
      const pSem = classifyExerciseSemantics(
        pVarMatch || { id: pL.variantId, name: pL.variantName }
      );
      const sSem = sL
        ? classifyExerciseSemantics(sVarMatch || { id: sL.variantId, name: sL.variantName })
        : null;
      const pText = `${pL.variantName} (${formatWorkoutSetPreview(pSem, pN?.actualWeight, pN?.actualReps)})`;
      const sText =
        sL && sN && sSem
          ? ` + ${sL.variantName} (${formatWorkoutSetPreview(sSem, sN.actualWeight, sN.actualReps)})`
          : '';
      return `Giro ${nextR + 1}/${totalR} • ${pText}${sText}`;
    }

    if (pairIdx + 1 < pairGroups.length) {
      const nextPg = pairGroups[pairIdx + 1];
      return `Coppia ${nextPg.pairCode} • Giro 1`;
    }
    if (standaloneItems.length > 0) {
      return `Esercizio Singolo • ${standaloneItems[0].log.variantName}`;
    }
    if (activeSession.metconLog) {
      return `Circuito Metcon • ${activeSession.metconLog.title}`;
    }
    return 'Blocco completato! Pronto per chiudere.';
  };

  const toggleStandaloneSetCompleted = (exerciseIdx: number, setIdx: number) => {
    const targetLog = activeSession.exerciseLogs[exerciseIdx];
    if (!targetLog) return;
    const targetSet = targetLog.sets[setIdx];
    if (!targetSet) return;

    const isNowCompleted = !targetSet.completed;

    updateActiveSession(prev => {
      const logs = [...prev.exerciseLogs];
      const tLog = { ...logs[exerciseIdx] };
      const sets = [...tLog.sets];
      sets[setIdx] = { ...sets[setIdx], completed: isNowCompleted };
      tLog.sets = sets;
      logs[exerciseIdx] = tLog;
      return { ...prev, exerciseLogs: logs };
    });

    if (isNowCompleted) {
      playShortBeep(880, 0.08);
      const currentStandalonePos = standaloneItems.findIndex(i => i.logIndex === exerciseIdx);
      const nextStandaloneItem =
        currentStandalonePos !== -1 && currentStandalonePos + 1 < standaloneItems.length
          ? standaloneItems[currentStandalonePos + 1]
          : null;

      const targetVar = variants.find(v => v.id === targetLog.variantId);
      const targetSem = classifyExerciseSemantics(
        targetVar || { id: targetLog.variantId, name: targetLog.variantName }
      );
      const nextSet = targetLog.sets[setIdx + 1];
      const nextUp = nextSet
        ? `Serie ${setIdx + 2} • ${targetLog.variantName} (${
            nextSet.targetPercent ? `${nextSet.targetPercent}% · ` : ''
          }${formatWorkoutSetPreview(targetSem, nextSet.actualWeight, nextSet.actualReps)})`
        : nextStandaloneItem
        ? `Prossimo Esercizio • ${nextStandaloneItem.log.variantName}`
        : `Aggiungi Serie ${targetLog.sets.length + 1} o passa al blocco successivo`;

      if (setIdx + 1 < targetLog.sets.length) {
        setStandaloneActiveSet(curr => ({ ...curr, [exerciseIdx]: setIdx + 1 }));
      } else if (nextStandaloneItem) {
        setActiveTab(`single-${nextStandaloneItem.logIndex}`);
      }

      const restTime = progressionMeta?.restSec || (targetLog.isFondamentale ? 120 : 90);
      startRestTimer(restTime, `Recupero ${targetLog.variantName} (S${setIdx + 1})`, nextUp);
    }
  };

  const handleAddStandaloneSet = (exerciseIdx: number) => {
    playShortBeep(650, 0.04);
    const currentLen = activeSession.exerciseLogs[exerciseIdx]?.sets.length || 0;
    updateActiveSession(prev => {
      const logs = [...prev.exerciseLogs];
      const tLog = { ...logs[exerciseIdx] };
      if (!tLog) return prev;
      const prevSet = tLog.sets[tLog.sets.length - 1];
      const nextSetNum = tLog.sets.length + 1;
      const tVar = variants.find(v => v.id === tLog.variantId);
      const tSem = classifyExerciseSemantics(tVar || { id: tLog.variantId, name: tLog.variantName });
      const fallbackNewWeight =
        tVar?.defaultUnit === 'metri' || tVar?.defaultUnit === 'calorie' || tSem.isCardio ? 1 : 0;
      const fallbackNewReps =
        tSem.isIsometric || tVar?.defaultUnit === 'secondi'
          ? 45
          : tSem.isCardio ||
            tVar?.defaultUnit === 'metri' ||
            tVar?.defaultUnit === 'calorie' ||
            tVar?.defaultUnit === 'ripetizioni'
          ? 1
          : 10;
      const newSet = {
        setNumber: nextSetNum,
        targetWeight: prevSet?.actualWeight ?? fallbackNewWeight,
        actualWeight: prevSet?.actualWeight ?? fallbackNewWeight,
        targetReps: prevSet?.actualReps ?? fallbackNewReps,
        actualReps: prevSet?.actualReps ?? fallbackNewReps,
        completed: false,
        isExtra: true
      };
      tLog.sets = [...tLog.sets, newSet];
      logs[exerciseIdx] = tLog;
      return { ...prev, exerciseLogs: logs };
    });
    setStandaloneActiveSet(curr => ({ ...curr, [exerciseIdx]: currentLen }));
  };

  const handleRemoveStandaloneSet = (exerciseIdx: number, setIdx: number) => {
    playShortBeep(500, 0.04);
    const currentLen = activeSession.exerciseLogs[exerciseIdx]?.sets.length || 1;
    updateActiveSession(prev => {
      const logs = [...prev.exerciseLogs];
      const tLog = { ...logs[exerciseIdx] };
      if (!tLog || tLog.sets.length <= 1) return prev;
      const remaining = tLog.sets
        .filter((_, idx) => idx !== setIdx)
        .map((s, idx) => ({ ...s, setNumber: idx + 1 }));
      tLog.sets = remaining;
      logs[exerciseIdx] = tLog;
      return { ...prev, exerciseLogs: logs };
    });
    setStandaloneActiveSet(curr => {
      const active = curr[exerciseIdx] ?? 0;
      const maxValid = Math.max(0, currentLen - 2);
      return { ...curr, [exerciseIdx]: Math.min(active, maxValid) };
    });
  };

  const handleRemoveStandaloneExercise = (exerciseIdx: number) => {
    const remainingStandalone = standaloneItems.filter(item => item.logIndex !== exerciseIdx);
    let nextTab = 'pair-0';
    if (remainingStandalone.length > 0) {
      const firstRemainingOldIdx = remainingStandalone[0].logIndex;
      const adjustedIdx = firstRemainingOldIdx > exerciseIdx ? firstRemainingOldIdx - 1 : firstRemainingOldIdx;
      nextTab = `single-${adjustedIdx}`;
    } else if (pairGroups.length === 0) {
      nextTab = activeSession.metconLog ? 'metcon' : activeSession.cardioLog ? 'cardio' : 'pair-0';
    }

    updateActiveSession(prev => ({
      ...prev,
      exerciseLogs: prev.exerciseLogs.filter((_, idx) => idx !== exerciseIdx)
    }));
    setConfirmRemoveStandaloneIdx(null);
    setActiveTab(nextTab);
  };

  const openAddStandaloneModal = () => {
    setSelectedVariantModal({
      isOpen: true,
      exerciseIndex: -1,
      currentVariantId: '',
      pattern: '',
      mode: 'add_standalone'
    });
  };

  const openAddPairModal = () => {
    setSelectedVariantModal({
      isOpen: true,
      exerciseIndex: -1,
      currentVariantId: '',
      pattern: '',
      mode: 'add_pair_1'
    });
  };

  const handleAddRoundToPair = (pairIdx: number) => {
    const pg = pairGroups[pairIdx];
    if (!pg) return;
    playShortBeep(650, 0.04);
    const currentLen = activeSession.exerciseLogs[pg.primaryLogIndex]?.sets.length || 0;
    updateActiveSession(prev => {
      const logs = [...prev.exerciseLogs];
      const appendOneSet = (exIdx: number | undefined, defaultReps: number) => {
        if (exIdx === undefined || !logs[exIdx]) return;
        const ex = { ...logs[exIdx] };
        const exVar = variants.find(v => v.id === ex.variantId);
        const exSem = classifyExerciseSemantics(exVar || { id: ex.variantId, name: ex.variantName });
        const fallbackNewWeight =
          exVar?.defaultUnit === 'metri' || exVar?.defaultUnit === 'calorie' || exSem.isCardio
            ? 1
            : 0;
        const fallbackNewReps =
          exSem.isIsometric || exVar?.defaultUnit === 'secondi'
            ? 45
            : exSem.isCardio ||
              exVar?.defaultUnit === 'metri' ||
              exVar?.defaultUnit === 'calorie' ||
              exVar?.defaultUnit === 'ripetizioni'
            ? 1
            : defaultReps;
        const prevSet = ex.sets[ex.sets.length - 1];
        ex.sets = [
          ...ex.sets,
          {
            setNumber: ex.sets.length + 1,
            targetWeight: prevSet?.actualWeight ?? fallbackNewWeight,
            actualWeight: prevSet?.actualWeight ?? fallbackNewWeight,
            targetReps: prevSet?.actualReps ?? fallbackNewReps,
            actualReps: prevSet?.actualReps ?? fallbackNewReps,
            completed: false,
            isExtra: true
          }
        ];
        logs[exIdx] = ex;
      };
      appendOneSet(pg.primaryLogIndex, 6);
      appendOneSet(pg.secondaryLogIndex, 10);
      return { ...prev, exerciseLogs: logs };
    });
    setPairActiveRound(curr => ({ ...curr, [pairIdx]: currentLen }));
  };

  const openFinishConfirmation = () => {
    setSaveAlsoAsRoutine(false);
    setSaveRoutineTitle(activeSession.routineTitle || 'Scheda Personalizzata');
    setSaveRoutineDayKey(activeSession.dayKey || 'lun');
    setShowFinishConfirm(true);
  };

  const handleCompleteCurrentRound = (pairIdx: number, roundIdx: number) => {
    const pg = pairGroups[pairIdx];
    if (!pg) return;
    const currentLogs = activeSession.exerciseLogs;
    const pLog = currentLogs[pg.primaryLogIndex];
    const sLog = pg.secondaryLogIndex !== undefined ? currentLogs[pg.secondaryLogIndex] : null;
    if (!pLog) return;

    const totalRounds = Math.max(pLog.sets.length, sLog?.sets.length || 0);

    updateActiveSession(prev => {
      const logs = [...prev.exerciseLogs];
      const updatedPrimary = { ...logs[pg.primaryLogIndex] };
      updatedPrimary.sets = updatedPrimary.sets.map((s, idx) =>
        idx === roundIdx ? { ...s, completed: true } : s
      );
      logs[pg.primaryLogIndex] = updatedPrimary;

      if (pg.secondaryLogIndex !== undefined && logs[pg.secondaryLogIndex]) {
        const updatedSec = { ...logs[pg.secondaryLogIndex] };
        updatedSec.sets = updatedSec.sets.map((s, idx) =>
          idx === roundIdx ? { ...s, completed: true } : s
        );
        logs[pg.secondaryLogIndex] = updatedSec;
      }
      return { ...prev, exerciseLogs: logs };
    });

    playTimerFinishBeep();
    const restTime = roundIdx === totalRounds - 1 ? 120 : 105;
    const restLabel = `Recupero Coppia ${pg.pairCode} (Giro ${roundIdx + 1})`;
    const nextUp = buildNextUpForPair(pairIdx, roundIdx);
    startRestTimer(restTime, restLabel, nextUp);

    if (roundIdx + 1 < totalRounds) {
      setPairActiveRound(curr => ({
        ...curr,
        [pairIdx]: roundIdx + 1
      }));
    } else if (pairIdx + 1 < pairGroups.length) {
      setActiveTab(`pair-${pairIdx + 1}`);
    } else if (standaloneItems.length > 0) {
      setActiveTab(`single-${standaloneItems[0].logIndex}`);
    } else if (activeSession.metconLog) {
      setActiveTab('metcon');
    }
  };

  const toggleSetCompleted = (pairIdx: number, exerciseIdx: number, setIdx: number) => {
    const currentLogs = activeSession.exerciseLogs;
    const targetLog = currentLogs[exerciseIdx];
    if (!targetLog) return;
    const targetSet = targetLog.sets[setIdx];
    if (!targetSet) return;

    const isNowCompleted = !targetSet.completed;

    const pg = pairGroups[pairIdx];
    let shouldTriggerRest = false;
    let restLabel = '';
    let nextRoundIdx = -1;
    let totalRoundsInPair = 4;

    if (isNowCompleted && pg) {
      const pLog = currentLogs[pg.primaryLogIndex];
      const sLog = pg.secondaryLogIndex !== undefined ? currentLogs[pg.secondaryLogIndex] : null;
      totalRoundsInPair = Math.max(pLog.sets.length, sLog?.sets.length || 0);

      const pWillBeDone = exerciseIdx === pg.primaryLogIndex ? true : (pLog.sets[setIdx]?.completed ?? false);
      const sWillBeDone = pg.secondaryLogIndex === undefined ||
        (exerciseIdx === pg.secondaryLogIndex ? true : (sLog?.sets[setIdx]?.completed ?? false));

      if (pWillBeDone && sWillBeDone) {
        shouldTriggerRest = true;
        restLabel = `Recupero Coppia ${pg.pairCode} (Giro ${setIdx + 1})`;
        if (setIdx + 1 < totalRoundsInPair) {
          nextRoundIdx = setIdx + 1;
        }
      }
    }

    updateActiveSession(prev => {
      const logs = [...prev.exerciseLogs];
      const tLog = { ...logs[exerciseIdx] };
      const sets = [...tLog.sets];
      sets[setIdx] = { ...sets[setIdx], completed: isNowCompleted };
      tLog.sets = sets;
      logs[exerciseIdx] = tLog;
      return { ...prev, exerciseLogs: logs };
    });

    if (isNowCompleted) {
      playShortBeep(880, 0.08);
    }

    if (shouldTriggerRest) {
      playTimerFinishBeep();
      const restTime = setIdx === totalRoundsInPair - 1 ? 120 : 105;
      const nextUp = buildNextUpForPair(pairIdx, setIdx);
      startRestTimer(restTime, restLabel, nextUp);

      if (nextRoundIdx !== -1) {
        setPairActiveRound(curr => ({
          ...curr,
          [pairIdx]: nextRoundIdx
        }));
      } else if (pairIdx + 1 < pairGroups.length) {
        setActiveTab(`pair-${pairIdx + 1}`);
      } else if (standaloneItems.length > 0) {
        setActiveTab(`single-${standaloneItems[0].logIndex}`);
      } else if (activeSession.metconLog) {
        setActiveTab('metcon');
      }
    }
  };

  const handleSelectVariantFromModal = (
    newVariantId: string,
    applyToMaster = true,
    initialSetsPreset?: StandaloneSetsPreset,
    resolvedVariantOverride?: ExerciseVariant
  ) => {
    const newVariant = resolvedVariantOverride ?? variants.find(v => v.id === newVariantId);
    if (!newVariant || newVariant.isArchived) return;

    const hasRecordedHistoryForVariant = (v: typeof newVariant) => {
      const summary = getVariantSummaryMetrics({
        variant: v,
        stats: variantWeights[v.id],
        userProfile,
        prsResetAt,
        sessionLogs
      });
      if (summary.hasUsablePerformance) return true;
      return sessionLogs.some(sess =>
        sess.exerciseLogs.some(
          l =>
            (l.variantId === v.id || l.variantName.toLowerCase() === v.name.toLowerCase()) &&
            l.sets.some(s => s.completed)
        )
      );
    };

    const getInitialWeightForNewEntry = (v: typeof newVariant) => {
      if (hasRecordedHistoryForVariant(v)) {
        return getLastRecordedWeightForVariant(v.id, v.name);
      }
      const sem = classifyExerciseSemantics(v);
      return v.defaultUnit === 'metri' || v.defaultUnit === 'calorie' || sem.isCardio ? 1 : 0;
    };

    const getDefaultRepsForNewEntry = (
      v: typeof newVariant,
      context: 'standalone' | 'pair'
    ) => {
      const sem = classifyExerciseSemantics(v);
      if (sem.isIsometric || v.defaultUnit === 'secondi') return 45;
      if (
        sem.isCardio ||
        v.defaultUnit === 'metri' ||
        v.defaultUnit === 'calorie' ||
        v.defaultUnit === 'ripetizioni'
      ) {
        return 1;
      }
      if (v.category === 'fondamentale') return context === 'pair' ? 6 : 5;
      return 10;
    };

    const defaultWeight = getInitialWeightForNewEntry(newVariant);

    // Mode 1: Step 1 of creating a live Super Set pair -> pick 1° exercise, then prompt for 2°
    if (selectedVariantModal.mode === 'add_pair_1') {
      setSelectedVariantModal({
        isOpen: true,
        exerciseIndex: -1,
        currentVariantId: '',
        pattern: '',
        mode: 'add_pair_2',
        pendingPrimaryId: newVariant.id,
        pendingPrimaryVariant: newVariant
      });
      return;
    }

    // Mode 2: Step 2 of creating a live Super Set pair -> add paired primary + secondary exercises (3 rounds default)
    if (selectedVariantModal.mode === 'add_pair_2' && selectedVariantModal.pendingPrimaryId) {
      const primaryVar =
        selectedVariantModal.pendingPrimaryVariant ??
        variants.find(v => v.id === selectedVariantModal.pendingPrimaryId);
      if (!primaryVar) return;

      const pWeight = getInitialWeightForNewEntry(primaryVar);
      const sWeight = defaultWeight;
      const pReps = getDefaultRepsForNewEntry(primaryVar, 'pair');
      const sReps = getDefaultRepsForNewEntry(newVariant, 'pair');
      const defaultRounds = 3;

      const primarySets = Array.from({ length: defaultRounds }, (_, i) => ({
        setNumber: i + 1,
        targetWeight: pWeight,
        actualWeight: pWeight,
        targetReps: pReps,
        actualReps: pReps,
        completed: false
      }));
      const secondarySets = Array.from({ length: defaultRounds }, (_, i) => ({
        setNumber: i + 1,
        targetWeight: sWeight,
        actualWeight: sWeight,
        targetReps: sReps,
        actualReps: sReps,
        completed: false
      }));

      const nextPairIndex = pairGroups.length;
      updateActiveSession(prev => ({
        ...prev,
        exerciseLogs: [
          ...prev.exerciseLogs,
          {
            variantId: primaryVar.id,
            variantName: primaryVar.name,
            isFondamentale: primaryVar.category === 'fondamentale',
            isStandalone: false,
            sets: primarySets
          },
          {
            variantId: newVariant.id,
            variantName: newVariant.name,
            isFondamentale: newVariant.category === 'fondamentale',
            isStandalone: false,
            sets: secondarySets
          }
        ]
      }));

      setSelectedVariantModal({ isOpen: false, exerciseIndex: -1, currentVariantId: '', pattern: '', mode: 'swap' });
      setActiveTab(`pair-${nextPairIndex}`);
      return;
    }

    // Mode 3: Adding a new standalone single exercise outside super sets
    if (selectedVariantModal.mode === 'add_standalone') {
      const newLogIndex = activeSession.exerciseLogs.length;
      const fallbackReps = getDefaultRepsForNewEntry(newVariant, 'standalone');
      const setCount = Math.max(1, initialSetsPreset?.sets || 1);
      const repsPerSet = initialSetsPreset?.reps ?? fallbackReps;

      const initialSets = Array.from({ length: setCount }, (_, i) => ({
        setNumber: i + 1,
        targetWeight: defaultWeight,
        actualWeight: defaultWeight,
        targetReps: repsPerSet,
        actualReps: repsPerSet,
        completed: false
      }));

      updateActiveSession(prev => ({
        ...prev,
        exerciseLogs: [
          ...prev.exerciseLogs,
          {
            variantId: newVariant.id,
            variantName: newVariant.name,
            isFondamentale: newVariant.category === 'fondamentale',
            isStandalone: true,
            sets: initialSets
          }
        ]
      }));

      setSelectedVariantModal({ isOpen: false, exerciseIndex: -1, currentVariantId: '', pattern: '', mode: 'swap' });
      setActiveTab(`single-${newLogIndex}`);
      return;
    }

    // Mode 4: Swapping an existing exercise
    const { exerciseIndex } = selectedVariantModal;
    if (exerciseIndex < 0) return;
    const oldLog = activeSession.exerciseLogs[exerciseIndex];

    updateActiveSession(prev => {
      const logs = [...prev.exerciseLogs];
      const existing = logs[exerciseIndex];
      if (!existing) return prev;

      const semantics = classifyExerciseSemantics(newVariant);
      const hasPercentageTargets = existing.sets.some(s => s.targetPercent !== undefined);
      const historical1RM = semantics.isProgressionEligible
        ? getBestEstimated1RMFromStats(
            variantWeights[newVariant.id],
            newVariant,
            userProfile,
            prsResetAt
          )
        : 0;
      const swapRef1RM = semantics.isProgressionEligible
        ? historical1RM > 0
          ? historical1RM
          : defaultWeight > 0
          ? calculateHistoricalEpley1RM(defaultWeight, 5)
          : 0
        : 0;
      const swapStep = getEffectiveRoundingStep(
        swapRef1RM,
        newVariant.suggestedStepKg || (semantics.defaultUnit === 'kg_lato' ? 2 : 2.5),
        'auto'
      );

      const updatedSets = existing.sets.map(s => {
        if (
          semantics.isProgressionEligible &&
          hasPercentageTargets &&
          s.targetPercent !== undefined &&
          swapRef1RM > 0
        ) {
          const pctWeight = roundToGymIncrement((swapRef1RM * s.targetPercent) / 100, swapStep);
          return {
            ...s,
            targetWeight: pctWeight,
            actualWeight: pctWeight
          };
        }
        return {
          ...s,
          targetPercent: undefined,
          targetWeight: defaultWeight,
          actualWeight: defaultWeight
        };
      });

      logs[exerciseIndex] = {
        ...existing,
        variantId: newVariant.id,
        variantName: newVariant.name,
        isFondamentale: newVariant.category === 'fondamentale',
        sets: updatedSets
      };

      return { ...prev, exerciseLogs: logs };
    });

    if (applyToMaster && oldLog && !oldLog.isStandalone) {
      const pairedPos = pairedIndices.indexOf(exerciseIndex);
      if (pairedPos !== -1) {
        const pairNum = Math.floor(pairedPos / 2);
        const isPrimary = pairedPos % 2 === 0;
        const pairCode = pairLetters[pairNum] || `${pairNum + 1}`;
        swapExerciseInRoutine(activeSession.routineId, `pair_${pairCode}`, isPrimary ? 'primary' : 'secondary', newVariant.id);
      }
    }

    setSelectedVariantModal({ isOpen: false, exerciseIndex: -1, currentVariantId: '', pattern: '', mode: 'swap' });
  };

  const handleApplyCustomMetcon = (newMetcon: MetconResultLog) => {
    const resolvedStatus =
      newMetcon.executionStatus === 'skipped'
        ? 'skipped'
        : resolveMetconExecutionStatus(newMetcon);
    updateActiveSession(prev => ({
      ...prev,
      metconLog: {
        ...newMetcon,
        executionStatus: resolvedStatus
      }
    }));
    setActiveTab('metcon');
  };

  const totalSets = activeSession.exerciseLogs.reduce((acc, log) => acc + log.sets.length, 0);
  const completedSets = activeSession.exerciseLogs.reduce(
    (acc, log) => acc + log.sets.filter(s => s.completed).length,
    0
  );
  const metconPresentation = activeSession.metconLog
    ? buildMetconResultPresentation(activeSession.metconLog, {
        context: 'pre_save',
        nowMs: now
      })
    : null;
  const isPureMetconSession = totalSets === 0 && Boolean(metconPresentation);
  const metconStatusToneClasses: Record<MetconDisplayStatusTone, string> = {
    success: 'text-emerald-400',
    info: 'text-sky-300',
    warning: 'text-amber-400',
    neutral: 'text-zinc-400'
  };
  const workoutProgressPercent =
    totalSets > 0
      ? Math.round((completedSets / totalSets) * 100)
      : isPureMetconSession &&
        (metconPresentation?.statusKind === 'completed' ||
          metconPresentation?.statusKind === 'manual_confirmed')
      ? 100
      : 0;
  const isSessionEmpty =
    pairGroups.length === 0 &&
    standaloneItems.length === 0 &&
    !activeSession.metconLog &&
    !activeSession.cardioLog &&
    !activeSession.cardioLiveState;
  const isShowingEmptyBuilder =
    isSessionEmpty && activeTab !== 'metcon' && activeTab !== 'cardio';

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 pb-32 pt-1.5 px-3 sm:px-4 max-w-lg mx-auto w-full box-border">
      {/* Slim Single-Row Sticky Session Bar (maximizes vertical space for active set) */}
      <header className="sticky top-0 z-20 -mx-3 sm:-mx-4 px-3 sm:px-4 pt-1.5 pb-1.5 mb-2 bg-zinc-950/95 backdrop-blur-xl border-b border-zinc-800/80">
        <div className="flex items-center justify-between gap-2 w-full">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" />
            <span className="text-xs font-mono font-bold text-emerald-400 shrink-0 tabular-nums">
              {formatSecs(workoutDurationSec)}
            </span>
            <span className="text-zinc-700 text-xs shrink-0">·</span>
            {isCustomEmptySession ? (
              <button
                type="button"
                onClick={() => setIsEditingTitle(v => !v)}
                className="flex items-center gap-1 min-w-0 text-left group"
                title="Rinomina scheda"
              >
                <h1 className="text-xs font-semibold text-zinc-200 group-hover:text-white truncate min-w-0">
                  {activeSession.routineTitle}
                </h1>
                <Pencil className="w-3 h-3 text-zinc-500 group-hover:text-emerald-400 shrink-0" />
              </button>
            ) : (
              <h1 className="text-xs font-semibold text-zinc-200 truncate min-w-0">
                {activeSession.routineTitle}
              </h1>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">

            {/* Compact HR Live Button */}
            <button
              type="button"
              onClick={() => setShowHeartRateModal(true)}
              className={`h-7 px-2 rounded-lg border text-[11px] font-semibold flex items-center gap-1 transition-colors shrink-0 ${
                isHrConnected
                  ? 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                  : isHrConnecting || canHrReconnect
                  ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                  : 'bg-zinc-900 hover:bg-zinc-800 border-zinc-800 text-zinc-400 hover:text-rose-400'
              }`}
              title={
                isHrConnected
                  ? `Fascia collegata: ${hrDeviceName || 'BLE'} (${currentBpm || '--'} BPM)`
                  : isHrConnecting
                  ? 'Connessione fascia cardio in corso...'
                  : canHrReconnect
                  ? `Connessione interrotta (${hrDeviceName || 'BLE'}) — tocca per riconnettere`
                  : 'Connetti Fascia Cardio BLE'
              }
            >
              <Heart
                className={`w-3 h-3 ${
                  isHrConnected && currentBpm ? 'fill-rose-500 text-rose-500' : ''
                }`}
              />
              <span className="font-mono tabular-nums">
                {isHrConnected ? (currentBpm ?? '--') : isHrConnecting ? '...' : 'FC'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setShowWarmupModal(true)}
              className="w-7 h-7 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 rounded-lg text-orange-400 flex items-center justify-center transition-colors shrink-0"
              title="Riscaldamento"
            >
              <Flame className="w-3.5 h-3.5 fill-current" />
            </button>

            <button
              type="button"
              onClick={openFinishConfirmation}
              className="h-7 px-2.5 bg-emerald-500 hover:bg-emerald-400 active:scale-95 text-zinc-950 font-bold text-[11px] rounded-lg flex items-center gap-1 transition-all shrink-0"
              title="Termina e salva allenamento"
            >
              <CheckCircle2 className="w-3.5 h-3.5 stroke-[2.5]" />
              <span>Termina</span>
            </button>

            <button
              type="button"
              onClick={() => setShowDiscardConfirm(true)}
              className="w-7 h-7 text-zinc-500 hover:text-red-400 rounded-lg hover:bg-zinc-900 flex items-center justify-center transition-colors shrink-0"
              title="Abbandona allenamento"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Hairline 2px Progress Bar + Subtle Meta & Live Calories */}
        <div className="mt-1.5 flex items-center gap-2">
          <div className="flex-1 bg-zinc-800/90 rounded-full h-1 overflow-hidden">
            <div
              className="bg-emerald-500 h-full transition-all duration-300 rounded-full"
              style={{ width: `${workoutProgressPercent}%` }}
            />
          </div>
          <button
            type="button"
            onClick={() => setShowBiometricsModal(true)}
            className="text-[10px] font-mono font-semibold text-amber-400 hover:text-amber-300 flex items-center gap-0.5 shrink-0 tabular-nums transition-colors"
            title="Stima calorie e dati utente"
          >
            <Flame className="w-2.5 h-2.5 fill-current shrink-0" />
            <span>~{calorieEstimate.totalKcal} kcal</span>
          </button>
          <span className="text-[10px] font-mono text-zinc-500 shrink-0 tabular-nums">
            {isPureMetconSession && metconPresentation
              ? `${metconPresentation.protocolLabel} · ${
                  metconPresentation.formattedForTimeScore ??
                  metconPresentation.formattedElapsed ??
                  metconPresentation.statusLabel ??
                  '—'
                }`
              : `${completedSets}/${totalSets} · Rip. ${formatSecs(totalActualRestSec)}`}
          </span>
        </div>

        {activeSession.fatigueAdjustmentsApplied && (
          <div className="mt-1.5 px-2 py-1 bg-amber-500/10 border border-amber-500/25 rounded-lg text-[10px] text-amber-300 flex items-center gap-1.5">
            <AlertTriangle className="w-3 h-3 text-amber-400 shrink-0" />
            <span className="truncate">Carichi adattati post-pallavolo (-25%)</span>
          </div>
        )}

        {progressionMeta && (
          <div className="mt-1.5 pt-1.5 border-t border-zinc-800/70">
            <button
              type="button"
              onClick={() => setShowProgressionNote(prev => !prev)}
              className="w-full flex items-center justify-between gap-2 text-left"
            >
              <div className="flex items-center gap-1.5 min-w-0 text-[11px]">
                <TrendingUp className="w-3 h-3 text-emerald-400 shrink-0" />
                <span className="font-semibold text-emerald-400 shrink-0 tabular-nums">
                  Sett. {progressionMeta.weekNumber}/{progressionMeta.totalWeeks} · G{progressionMeta.dayInWeek}
                </span>
                <span className="text-zinc-400 truncate">
                  · {progressionMeta.methodTag}
                </span>
              </div>
              <span className="text-[10px] text-zinc-500 shrink-0">
                {showProgressionNote ? 'Chiudi' : 'Guida'}
              </span>
            </button>
            {showProgressionNote && (
              <p className="mt-1.5 text-[11px] text-zinc-300 leading-relaxed bg-zinc-900 rounded-xl p-2.5 border border-zinc-800">
                <strong className="text-white">{progressionMeta.phase}</strong> — {progressionMeta.coachingNote}
              </p>
            )}
          </div>
        )}

        {isCustomEmptySession && isEditingTitle && (
          <div className="mt-1.5 pt-1.5 border-t border-zinc-800/70 flex items-center gap-1.5">
            <input
              type="text"
              value={activeSession.routineTitle}
              placeholder="Nome della scheda..."
              autoFocus
              onFocus={e => e.currentTarget.select()}
              onChange={e =>
                updateActiveSession(prev => ({
                  ...prev,
                  routineTitle: e.target.value
                }))
              }
              onKeyDown={e => {
                if (e.key === 'Enter') setIsEditingTitle(false);
              }}
              className="flex-1 min-w-0 bg-zinc-900 border border-emerald-500/60 rounded-lg px-2.5 py-1 text-xs text-white focus:outline-none"
            />
            <button
              type="button"
              onClick={() => {
                if (!activeSession.routineTitle.trim()) {
                  updateActiveSession(prev => ({
                    ...prev,
                    routineTitle: 'Scheda Personalizzata'
                  }));
                }
                setIsEditingTitle(false);
              }}
              className="h-7 px-2.5 rounded-lg bg-emerald-500 text-zinc-950 text-[11px] font-bold shrink-0"
            >
              OK
            </button>
          </div>
        )}
      </header>

      {/* Compact Single-Line Section Switcher */}
      <nav aria-label="Sezioni Allenamento" className="mb-2 w-full">
        <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none w-full py-0.5">
          {pairGroups.map((pg, idx) => {
            const pLog = activeSession.exerciseLogs[pg.primaryLogIndex];
            const sLog = pg.secondaryLogIndex !== undefined ? activeSession.exerciseLogs[pg.secondaryLogIndex] : null;
            const totalPairSets = (pLog?.sets.length || 0) + (sLog?.sets.length || 0);
            const donePairSets = (pLog?.sets.filter(s => s.completed).length || 0) +
                                 (sLog?.sets.filter(s => s.completed).length || 0);
            const isPairFinished = totalPairSets > 0 && donePairSets === totalPairSets;
            const isPairActive = activeTab === `pair-${idx}`;

            return (
              <button
                key={pg.pairIndex}
                type="button"
                onClick={() => setActiveTab(`pair-${idx}`)}
                className={`h-8 px-2.5 rounded-lg border text-xs font-semibold transition-colors flex items-center gap-1.5 shrink-0 whitespace-nowrap ${
                  isPairActive
                    ? 'bg-emerald-500/15 border-emerald-500/70 text-white'
                    : isPairFinished
                    ? 'bg-zinc-900 border-emerald-500/30 text-emerald-400'
                    : 'bg-zinc-900/70 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <span>Coppia {pg.pairCode}</span>
                <span className="text-[10px] font-mono tabular-nums opacity-75">
                  {donePairSets}/{totalPairSets}
                </span>
                {isPairFinished && <Check className="w-3 h-3 text-emerald-400 stroke-[3]" />}
              </button>
            );
          })}

          {standaloneItems.map(({ log, logIndex }) => {
            const totalS = log.sets.length;
            const doneS = log.sets.filter(s => s.completed).length;
            const isFinished = totalS > 0 && doneS === totalS;
            const isSingleActive = activeTab === `single-${logIndex}`;

            return (
              <button
                key={`single-${logIndex}`}
                type="button"
                onClick={() => setActiveTab(`single-${logIndex}`)}
                className={`h-8 px-2.5 rounded-lg border text-xs font-semibold transition-colors flex items-center gap-1.5 shrink-0 max-w-[160px] ${
                  isSingleActive
                    ? isProgressionSession
                      ? 'bg-emerald-500/15 border-emerald-500/70 text-white'
                      : 'bg-violet-500/15 border-violet-500/70 text-white'
                    : isFinished
                    ? 'bg-zinc-900 border-emerald-500/30 text-emerald-400'
                    : 'bg-zinc-900/70 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <span className="truncate">{log.variantName}</span>
                <span className="text-[10px] font-mono tabular-nums opacity-75 shrink-0">
                  {doneS}/{totalS}
                </span>
                {isFinished && <Check className="w-3 h-3 text-emerald-400 stroke-[3] shrink-0" />}
              </button>
            );
          })}

          <button
            type="button"
            onClick={openAddStandaloneModal}
            className="h-8 px-2.5 rounded-lg border border-dashed border-zinc-700 bg-zinc-900/50 hover:border-violet-500/60 text-zinc-300 hover:text-violet-300 text-xs font-medium flex items-center gap-1 shrink-0 whitespace-nowrap transition-colors"
            title="Aggiungi un esercizio singolo"
          >
            <Plus className="w-3.5 h-3.5 text-violet-400" />
            <span>Singolo</span>
          </button>

          {isCustomEmptySession && (
            <button
              type="button"
              onClick={openAddPairModal}
              className="h-8 px-2.5 rounded-lg border border-dashed border-zinc-700 bg-zinc-900/50 hover:border-emerald-500/60 text-zinc-300 hover:text-emerald-300 text-xs font-medium flex items-center gap-1 shrink-0 whitespace-nowrap transition-colors"
              title="Aggiungi una super serie a coppia"
            >
              <Plus className="w-3.5 h-3.5 text-emerald-400" />
              <span>Super Serie</span>
            </button>
          )}

          {(() => {
            const metconStatus = activeSession.metconLog
              ? resolveMetconExecutionStatus(activeSession.metconLog, now)
              : undefined;
            const isMetconCompleted = metconStatus === 'completed';
            const isMetconStarted = metconStatus === 'started';
            return (
              <button
                type="button"
                onClick={() => setActiveTab('metcon')}
                className={`h-8 px-2.5 rounded-lg border text-xs font-semibold transition-colors flex items-center gap-1.5 shrink-0 whitespace-nowrap ${
                  activeTab === 'metcon'
                    ? 'bg-orange-500/15 border-orange-500/70 text-white'
                    : isMetconCompleted
                    ? 'bg-zinc-900 border-emerald-500/40 text-emerald-300'
                    : isMetconStarted
                    ? 'bg-zinc-900 border-orange-500/40 text-orange-400'
                    : 'bg-zinc-900/70 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Flame className="w-3 h-3 text-orange-400" />
                <span>Metcon</span>
                {isMetconCompleted && <Check className="w-3 h-3 text-emerald-400 stroke-[3] shrink-0" />}
              </button>
            );
          })()}

          {(() => {
            const cardioLive = activeSession.cardioLiveState;
            const cardioStatus = activeSession.cardioLog?.executionStatus;
            const isCardioRunning = cardioLive?.status === 'running';
            const isCardioCompleted =
              !cardioLive &&
              (cardioStatus === 'completed' ||
                (cardioStatus === undefined && Boolean(activeSession.cardioLog?.durationMin)));
            const isCardioStarted = Boolean(cardioLive) || cardioStatus === 'started';
            return (
              <button
                type="button"
                onClick={() => setActiveTab('cardio')}
                className={`h-8 px-2.5 rounded-lg border text-xs font-semibold transition-colors flex items-center gap-1.5 shrink-0 whitespace-nowrap ${
                  activeTab === 'cardio'
                    ? 'bg-cyan-500/15 border-cyan-500/70 text-white'
                    : isCardioRunning
                    ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-300'
                    : isCardioCompleted
                    ? 'bg-zinc-900 border-cyan-500/40 text-cyan-300'
                    : isCardioStarted
                    ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                    : 'bg-zinc-900/70 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Activity className="w-3 h-3 text-cyan-400" />
                <span>
                  {isCardioRunning
                    ? 'Cardio · Live'
                    : isCardioStarted && !isCardioCompleted
                    ? 'Cardio · In corso'
                    : 'Cardio'}
                </span>
                {isCardioCompleted && <Check className="w-3 h-3 text-cyan-400 stroke-[3] shrink-0" />}
              </button>
            );
          })()}
        </div>
      </nav>

      {/* EMPTY CUSTOM WORKOUT BUILDER CANVAS (Live Personalization on Start) */}
      {isShowingEmptyBuilder && (
        <div className="bg-zinc-900 border border-zinc-800 apple3d:ring-1 apple3d:ring-black/[0.04] rounded-2xl p-4 space-y-4 w-full box-border">
          <div className="space-y-1">
            <span className="text-[11px] font-semibold text-emerald-400 uppercase tracking-wider">
              Seduta Libera
            </span>
            <h2 className="text-lg font-bold text-white leading-snug">
              Personalizza la scheda al momento
            </h2>
            <p className="text-xs text-zinc-400 leading-relaxed">
              Scegli cosa aggiungere qui sotto: puoi modificare pesi, serie, ripetizioni e ordine dal vivo.
            </p>
          </div>

          <div className="space-y-1.5">
            <label className="block text-[11px] font-medium text-zinc-400 px-0.5">
              Nome seduta (modificabile)
            </label>
            <input
              type="text"
              value={activeSession.routineTitle}
              placeholder="Es. Upper Body Rapido"
              onFocus={e => e.currentTarget.select()}
              onChange={e =>
                updateActiveSession(prev => ({
                  ...prev,
                  routineTitle: e.target.value
                }))
              }
              onBlur={() => {
                if (!activeSession.routineTitle.trim()) {
                  updateActiveSession(prev => ({
                    ...prev,
                    routineTitle: 'Scheda Personalizzata'
                  }));
                }
              }}
              className="w-full bg-zinc-950 border border-zinc-800 focus:border-emerald-500 rounded-xl px-3 py-2.5 text-sm font-semibold text-white focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-2">
            <button
              type="button"
              onClick={openAddStandaloneModal}
              className="w-full p-3.5 rounded-2xl bg-violet-500/15 hover:bg-violet-500/25 border border-violet-500/40 text-left flex items-center justify-between gap-3 transition-all active:scale-[0.99]"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-violet-500/20 text-violet-300 flex items-center justify-center shrink-0">
                  <Dumbbell className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-bold text-white truncate">
                    Aggiungi Esercizio Singolo
                  </div>
                  <div className="text-[11px] text-zinc-400 truncate">
                    Serie libere o preset 3×10, 4×10, 5×5
                  </div>
                </div>
              </div>
              <Plus className="w-4 h-4 text-violet-400 shrink-0 stroke-[2.5]" />
            </button>

            <button
              type="button"
              onClick={openAddPairModal}
              className="w-full p-3.5 rounded-2xl bg-emerald-500/12 hover:bg-emerald-500/20 border border-emerald-500/35 text-left flex items-center justify-between gap-3 transition-all active:scale-[0.99]"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0">
                  <Layers className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-bold text-white truncate">
                    Aggiungi Super Serie (Coppia)
                  </div>
                  <div className="text-[11px] text-zinc-400 truncate">
                    Abbina 2 esercizi a giri alternati
                  </div>
                </div>
              </div>
              <Plus className="w-4 h-4 text-emerald-400 shrink-0 stroke-[2.5]" />
            </button>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setShowMetconModal(true)}
                className="p-3 rounded-2xl bg-orange-500/15 hover:bg-orange-500/20 border border-orange-500/35 text-left flex items-center gap-2.5 transition-all active:scale-[0.99]"
              >
                <Flame className="w-4 h-4 text-orange-400 shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-bold text-white truncate">Metcon / WOD</div>
                  <div className="text-[10px] text-zinc-400 truncate">AMRAP o EMOM</div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('cardio')}
                className="p-3 rounded-2xl bg-cyan-500/15 hover:bg-cyan-500/20 border border-cyan-500/35 text-left flex items-center gap-2.5 transition-all active:scale-[0.99]"
              >
                <Activity className="w-4 h-4 text-cyan-400 shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-bold text-white truncate">Cardio</div>
                  <div className="text-[10px] text-zinc-400 truncate">Già svolta o live</div>
                </div>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Area: Super Set Pair View */}
      {activeTab.startsWith('pair-') && currentPairGroup && primaryLog && (
        <div className="space-y-2 w-full">
          {/* Compact Inline Pair Header + Mode Toggle */}
          <div className="flex items-center justify-between gap-2 px-0.5">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-sm font-bold text-white truncate">
                Coppia {currentPairGroup.pairCode}
              </span>
              <span className="text-xs text-zinc-500 truncate">
                · {currentPairGroup.isSuperSet ? `${maxRounds} giri` : 'Singolo'}
              </span>
            </div>

            <div className="flex items-center gap-0.5 bg-zinc-900 p-0.5 rounded-lg border border-zinc-800 shrink-0">
              <button
                type="button"
                onClick={() => setViewMode('focus')}
                className={`px-2 py-1 rounded-md text-[11px] font-semibold transition-colors flex items-center gap-1 ${
                  viewMode === 'focus'
                    ? 'bg-emerald-500 text-zinc-950'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                <Layers className="w-3 h-3" />
                <span>Focus</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('matrix')}
                className={`px-2 py-1 rounded-md text-[11px] font-semibold transition-colors flex items-center gap-1 ${
                  viewMode === 'matrix'
                    ? 'bg-emerald-500 text-zinc-950'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                <LayoutGrid className="w-3 h-3" />
                <span>Tutti</span>
              </button>
            </div>
          </div>

          {/* MODE 1: ZERO-SCROLL ROUND-BY-ROUND FOCUS */}
          {viewMode === 'focus' && (
            <div className="space-y-2 w-full">
              {/* Compact Round Stepper */}
              <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none w-full py-0.5">
                {Array.from({ length: maxRounds }).map((_, rIdx) => {
                  const pDone = primaryLog.sets[rIdx]?.completed ?? false;
                  const sDone = secondaryLog ? (secondaryLog.sets[rIdx]?.completed ?? false) : true;
                  const isRoundDone = pDone && sDone;
                  const isCurrent = rIdx === currentRoundIdx;

                  return (
                    <button
                      key={rIdx}
                      type="button"
                      onClick={() => setPairActiveRound(curr => ({ ...curr, [activePairIndex]: rIdx }))}
                      className={`h-8 px-2.5 flex-1 rounded-lg border text-center transition-all flex items-center justify-center gap-1 font-semibold text-xs min-w-[56px] tabular-nums ${
                        isCurrent
                          ? 'bg-zinc-800 border-emerald-400 text-white apple3d:border-emerald-500 apple3d:ring-2 apple3d:ring-emerald-500/30 apple3d:text-emerald-700'
                          : isRoundDone
                          ? 'bg-emerald-950/30 border-emerald-500/40 text-emerald-300'
                          : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:border-zinc-700'
                      }`}
                    >
                      {isRoundDone ? (
                        <Check className="w-3 h-3 text-emerald-400 stroke-[3] shrink-0" />
                      ) : (
                        <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${isCurrent ? 'bg-emerald-400' : 'bg-zinc-600'}`} />
                      )}
                      <span className="truncate">G{rIdx + 1}</span>
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => handleAddRoundToPair(activePairIndex)}
                  className="h-8 px-2.5 rounded-lg border border-dashed border-zinc-700 bg-zinc-900/50 hover:border-emerald-500/60 text-zinc-300 hover:text-emerald-300 text-xs font-medium flex items-center gap-1 shrink-0"
                  title="Aggiungi un giro alla coppia"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Giro</span>
                </button>
              </div>

              {/* ACTIVE ROUND HERO CARD (Zero-Scroll: Both Exercises + CTA fit cleanly) */}
              <div className="bg-zinc-900 border border-zinc-800 apple3d:ring-1 apple3d:ring-black/[0.04] rounded-2xl p-3 space-y-2.5 w-full box-border">
                {/* Round Header */}
                <div className="flex items-center justify-between pb-2 border-b border-zinc-800/80">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-xs font-bold text-emerald-400 tabular-nums">
                      Giro {currentRoundIdx + 1} di {maxRounds}
                    </span>
                    {isCurrentRoundCompleted && (
                      <span className="text-[11px] font-medium text-emerald-300 flex items-center gap-0.5">
                        <Check className="w-3 h-3 stroke-[3]" /> Completato
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      startRestTimer(
                        105,
                        `Recupero Coppia ${currentPairGroup.pairCode}`,
                        buildNextUpForPair(activePairIndex, currentRoundIdx)
                      )
                    }
                    className="h-7 px-2.5 text-[11px] font-semibold text-zinc-300 hover:text-emerald-400 bg-zinc-800/90 rounded-lg border border-zinc-700/80 flex items-center gap-1 shrink-0"
                  >
                    <Timer className="w-3 h-3 text-emerald-400" />
                    <span>Riposo</span>
                  </button>
                </div>

                {/* 1° Esercizio: Fondamentale */}
                {primarySet && (() => {
                  const pConstraints = getExerciseSetInputConstraints({
                    variant: pVariant || { id: primaryLog.variantId, name: primaryLog.variantName },
                    isFondamentale: primaryLog.isFondamentale
                  });
                  const pSemantics = pConstraints.semantics;
                  const pUnit = getLeftInputUnitLabel(pSemantics);
                  const pIsInterval =
                    pSemantics.isCardio ||
                    pSemantics.defaultUnit === 'metri' ||
                    pSemantics.defaultUnit === 'calorie';
                  const pRepsUnit = pSemantics.isIsometric ? 's' : pIsInterval ? 'serie' : 'r';
                  const pStep = pConstraints.primary.step;
                  const pBio = getBodyweightBiomechanics(pVariant || primaryLog.variantName, primarySet.actualWeight ?? 0, userProfile);
                  return (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[11px] font-semibold text-emerald-400 shrink-0">
                            1° · {primarySet.targetReps || 5}{pIsInterval ? ' ' : ''}{pRepsUnit}
                          </span>
                          <h3 className="font-semibold text-sm text-white truncate">
                            {primaryLog.variantName}
                          </h3>
                        </div>
                        {pSemantics.supportsBodyweightBiomechanicsInUi && pBio.isBodyweight && (
                          <button
                            type="button"
                            onClick={() => setShowBiometricsModal(true)}
                            className="text-[10px] text-emerald-400/90 hover:text-emerald-300 font-mono tabular-nums mt-0.5 text-left truncate block max-w-full"
                          >
                            Corpo libero ~{pBio.bodyMassMovedKg}kg ({userProfile.weightKg}kg·{userProfile.heightCm}cm)
                            {(primarySet.actualWeight ?? 0) > 0 ? ` → Tot ~${pBio.effectiveLoadKg}kg` : ' · 0 = solo C.L.'}
                          </button>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() =>
                          setSelectedVariantModal({
                            isOpen: true,
                            exerciseIndex: currentPairGroup.primaryLogIndex,
                            currentVariantId: primaryLog.variantId,
                            pattern: pVariant?.parentPattern || '',
                            mode: 'swap'
                          })
                        }
                        className="px-2 py-1 text-zinc-400 hover:text-emerald-400 rounded-lg hover:bg-zinc-800 flex items-center gap-1 text-[11px] shrink-0"
                        title="Varia esercizio"
                      >
                        <ArrowRightLeft className="w-3 h-3" />
                        <span>Varia</span>
                      </button>
                    </div>

                    {pProgression && pProgression.type === 'increase' && (
                      <div className="px-2.5 py-1 bg-emerald-500/10 border border-emerald-500/25 rounded-lg text-[11px] text-emerald-300 flex items-center gap-1.5">
                        <Sparkles className="w-3 h-3 text-emerald-400 shrink-0" />
                        <span className="truncate">{pProgression.badgeText}: {pProgression.message}</span>
                      </div>
                    )}

                    {/* Inline Controls Row: Weight, Reps, Check */}
                    <div className="flex items-center gap-1.5 w-full">
                      {/* Weight Inline Stepper */}
                      <div className="flex items-center bg-zinc-950 rounded-xl border border-zinc-800 p-0.5 flex-[1.25] min-w-0">
                        <button
                          type="button"
                          onClick={() => handleWeightChange(currentPairGroup.primaryLogIndex, currentRoundIdx, -pStep)}
                          className="w-8 h-9 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-zinc-200 flex items-center justify-center active:scale-95 shrink-0"
                          aria-label="Diminuisci peso"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <div className="flex items-baseline justify-center flex-1 min-w-0 px-0.5">
                          <EditableNumberInput
                            min={pConstraints.primary.min}
                            max={pConstraints.primary.max}
                            allowDecimal={pConstraints.primary.allowDecimal}
                            value={primarySet.actualWeight ?? 0}
                            onChange={val => handleSetInlineWeight(currentPairGroup.primaryLogIndex, currentRoundIdx, val)}
                            ariaLabel={`Carico ${primaryLog.variantName} in ${pUnit}`}
                            className="w-full min-w-0 bg-transparent text-center text-sm font-bold font-mono text-white tabular-nums focus:outline-none focus:bg-zinc-800/80 rounded py-1"
                          />
                          <span className="text-[10px] text-zinc-500 pr-1 shrink-0">{pUnit}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleWeightChange(currentPairGroup.primaryLogIndex, currentRoundIdx, +pStep)}
                          className="w-8 h-9 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-zinc-200 flex items-center justify-center active:scale-95 shrink-0"
                          aria-label="Aumenta peso"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {/* Reps / Duration / Intervals Inline Stepper */}
                      <div className="flex items-center bg-zinc-950 rounded-xl border border-zinc-800 p-0.5 flex-1 min-w-0">
                        <button
                          type="button"
                          onClick={() => handleRepsChange(currentPairGroup.primaryLogIndex, currentRoundIdx, -1)}
                          className="w-8 h-9 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-zinc-200 flex items-center justify-center active:scale-95 shrink-0"
                          aria-label="Diminuisci ripetizioni"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <div className="flex items-baseline justify-center flex-1 min-w-0 px-0.5">
                          <EditableNumberInput
                            min={pConstraints.secondary.min}
                            max={pConstraints.secondary.max}
                            allowDecimal={pConstraints.secondary.allowDecimal}
                            value={primarySet.actualReps ?? 0}
                            onChange={val => handleSetInlineReps(currentPairGroup.primaryLogIndex, currentRoundIdx, val)}
                            ariaLabel={`${pSemantics.isIsometric ? 'Durata (sec)' : pIsInterval ? 'Serie / Intervalli' : 'Ripetizioni'} ${primaryLog.variantName}`}
                            className="w-full min-w-0 bg-transparent text-center text-sm font-bold font-mono text-white tabular-nums focus:outline-none focus:bg-zinc-800/80 rounded py-1"
                          />
                          <span className="text-[10px] text-zinc-500 pr-1 shrink-0">{pSemantics.isIsometric ? 's' : pIsInterval ? 's/i' : 'r'}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRepsChange(currentPairGroup.primaryLogIndex, currentRoundIdx, +1)}
                          className="w-8 h-9 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-zinc-200 flex items-center justify-center active:scale-95 shrink-0"
                          aria-label="Aumenta ripetizioni"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {/* Complete Check */}
                      <button
                        type="button"
                        onClick={() => toggleSetCompleted(activePairIndex, currentPairGroup.primaryLogIndex, currentRoundIdx)}
                        className={`w-10 h-10 rounded-xl flex items-center justify-center transition-all active:scale-95 shrink-0 ${
                          primarySet.completed
                            ? 'bg-emerald-500 text-zinc-950'
                            : 'bg-zinc-800 text-zinc-400 hover:text-white border border-zinc-700'
                        }`}
                        aria-label={primarySet.completed ? 'Serie completata' : 'Completa serie'}
                      >
                        <Check className="w-4 h-4 stroke-[3]" />
                      </button>
                    </div>
                  </div>
                  );
                })()}

                {/* Hairline Connector between 1° and 2° exercise */}
                {secondaryLog && secondarySet && (
                  <div className="flex items-center gap-2 text-[10px] text-zinc-500 pt-0.5">
                    <span className="h-px bg-zinc-800 flex-1" />
                    <span>Subito dopo · senza recupero</span>
                    <span className="h-px bg-zinc-800 flex-1" />
                  </div>
                )}

                {/* 2° Esercizio: Metabolico */}
                {secondaryLog && secondarySet && currentPairGroup.secondaryLogIndex !== undefined && (() => {
                  const sConstraints = getExerciseSetInputConstraints({
                    variant: sVariant || { id: secondaryLog.variantId, name: secondaryLog.variantName },
                    isFondamentale: secondaryLog.isFondamentale
                  });
                  const sSemantics = sConstraints.semantics;
                  const sUnit = getLeftInputUnitLabel(sSemantics);
                  const sIsInterval =
                    sSemantics.isCardio ||
                    sSemantics.defaultUnit === 'metri' ||
                    sSemantics.defaultUnit === 'calorie';
                  const sRepsUnit = sSemantics.isIsometric ? 's' : sIsInterval ? 's/i' : 'r';
                  const sStep = sConstraints.primary.step;
                  const sBio = getBodyweightBiomechanics(sVariant || secondaryLog.variantName, secondarySet.actualWeight ?? 0, userProfile);
                  return (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[11px] font-semibold text-amber-400 shrink-0">
                            2° · {secondarySet.targetReps || 10}{sRepsUnit}
                          </span>
                          <h3 className="font-semibold text-sm text-white truncate">
                            {secondaryLog.variantName}
                          </h3>
                        </div>
                        {sSemantics.supportsBodyweightBiomechanicsInUi && sBio.isBodyweight && (
                          <button
                            type="button"
                            onClick={() => setShowBiometricsModal(true)}
                            className="text-[10px] text-amber-400/90 hover:text-amber-300 font-mono tabular-nums mt-0.5 text-left truncate block max-w-full"
                          >
                            Corpo libero ~{sBio.bodyMassMovedKg}kg ({userProfile.weightKg}kg·{userProfile.heightCm}cm)
                            {(secondarySet.actualWeight ?? 0) > 0 ? ` → Tot ~${sBio.effectiveLoadKg}kg` : ' · 0 = solo C.L.'}
                          </button>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() =>
                          setSelectedVariantModal({
                            isOpen: true,
                            exerciseIndex: currentPairGroup.secondaryLogIndex!,
                            currentVariantId: secondaryLog.variantId,
                            pattern: sVariant?.parentPattern || '',
                            mode: 'swap'
                          })
                        }
                        className="px-2 py-1 text-zinc-400 hover:text-amber-400 rounded-lg hover:bg-zinc-800 flex items-center gap-1 text-[11px] shrink-0"
                        title="Varia esercizio"
                      >
                        <ArrowRightLeft className="w-3 h-3" />
                        <span>Varia</span>
                      </button>
                    </div>

                    {sProgression && sProgression.type === 'increase' && (
                      <div className="px-2.5 py-1 bg-amber-500/10 border border-amber-500/25 rounded-lg text-[11px] text-amber-300 flex items-center gap-1.5">
                        <Sparkles className="w-3 h-3 text-amber-400 shrink-0" />
                        <span className="truncate">{sProgression.badgeText}: {sProgression.message}</span>
                      </div>
                    )}

                    {/* Inline Controls Row: Weight, Reps, Check */}
                    <div className="flex items-center gap-1.5 w-full">
                      <div className="flex items-center bg-zinc-950 rounded-xl border border-zinc-800 p-0.5 flex-[1.25] min-w-0">
                        <button
                          type="button"
                          onClick={() => handleWeightChange(currentPairGroup.secondaryLogIndex!, currentRoundIdx, -sStep)}
                          className="w-8 h-9 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-zinc-200 flex items-center justify-center active:scale-95 shrink-0"
                          aria-label="Diminuisci peso"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <div className="flex items-baseline justify-center flex-1 min-w-0 px-0.5">
                          <EditableNumberInput
                            min={sConstraints.primary.min}
                            max={sConstraints.primary.max}
                            allowDecimal={sConstraints.primary.allowDecimal}
                            value={secondarySet.actualWeight ?? 0}
                            onChange={val => handleSetInlineWeight(currentPairGroup.secondaryLogIndex!, currentRoundIdx, val)}
                            ariaLabel={`Carico ${secondaryLog.variantName} in ${sUnit}`}
                            className="w-full min-w-0 bg-transparent text-center text-sm font-bold font-mono text-white tabular-nums focus:outline-none focus:bg-zinc-800/80 rounded py-1"
                          />
                          <span className="text-[10px] text-zinc-500 pr-1 shrink-0">{sUnit}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleWeightChange(currentPairGroup.secondaryLogIndex!, currentRoundIdx, +sStep)}
                          className="w-8 h-9 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-zinc-200 flex items-center justify-center active:scale-95 shrink-0"
                          aria-label="Aumenta peso"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div className="flex items-center bg-zinc-950 rounded-xl border border-zinc-800 p-0.5 flex-1 min-w-0">
                        <button
                          type="button"
                          onClick={() => handleRepsChange(currentPairGroup.secondaryLogIndex!, currentRoundIdx, -1)}
                          className="w-8 h-9 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-zinc-200 flex items-center justify-center active:scale-95 shrink-0"
                          aria-label="Diminuisci ripetizioni"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <div className="flex items-baseline justify-center flex-1 min-w-0 px-0.5">
                          <EditableNumberInput
                            min={sConstraints.secondary.min}
                            max={sConstraints.secondary.max}
                            allowDecimal={sConstraints.secondary.allowDecimal}
                            value={secondarySet.actualReps ?? 0}
                            onChange={val => handleSetInlineReps(currentPairGroup.secondaryLogIndex!, currentRoundIdx, val)}
                            ariaLabel={`${sSemantics.isIsometric ? 'Durata (sec)' : sIsInterval ? 'Serie / Intervalli' : 'Ripetizioni'} ${secondaryLog.variantName}`}
                            className="w-full min-w-0 bg-transparent text-center text-sm font-bold font-mono text-white tabular-nums focus:outline-none focus:bg-zinc-800/80 rounded py-1"
                          />
                          <span className="text-[10px] text-zinc-500 pr-1 shrink-0">{sRepsUnit}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRepsChange(currentPairGroup.secondaryLogIndex!, currentRoundIdx, +1)}
                          className="w-8 h-9 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-zinc-200 flex items-center justify-center active:scale-95 shrink-0"
                          aria-label="Aumenta ripetizioni"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => toggleSetCompleted(activePairIndex, currentPairGroup.secondaryLogIndex!, currentRoundIdx)}
                        className={`w-10 h-10 rounded-xl flex items-center justify-center transition-all active:scale-95 shrink-0 ${
                          secondarySet.completed
                            ? 'bg-amber-500 text-zinc-950'
                            : 'bg-zinc-800 text-zinc-400 hover:text-white border border-zinc-700'
                        }`}
                        aria-label={secondarySet.completed ? 'Serie completata' : 'Completa serie'}
                      >
                        <Check className="w-4 h-4 stroke-[3]" />
                      </button>
                    </div>
                  </div>
                  );
                })()}

                {/* ONE-TAP COMPLETE ROUND & LAUNCH FOCUS REST CTA */}
                {!isCurrentRoundCompleted && (
                  <button
                    type="button"
                    onClick={() => handleCompleteCurrentRound(activePairIndex, currentRoundIdx)}
                    className="w-full h-11 bg-emerald-500 hover:bg-emerald-400 active:scale-[0.99] text-zinc-950 font-bold text-sm rounded-xl flex items-center justify-center gap-2 transition-all mt-1"
                  >
                    <CheckCircle2 className="w-4 h-4 stroke-[2.5]" />
                    <span>Completa Giro {currentRoundIdx + 1} · Avvia Riposo</span>
                  </button>
                )}

                {/* Round Completion & Navigation Banner */}
                {isCurrentRoundCompleted && currentRoundIdx < maxRounds - 1 && (
                  <div className="p-2.5 bg-emerald-500/10 border border-emerald-500/30 rounded-xl flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-emerald-300 truncate">
                      Giro {currentRoundIdx + 1} completato
                    </span>
                    <button
                      type="button"
                      onClick={() => setPairActiveRound(curr => ({ ...curr, [activePairIndex]: currentRoundIdx + 1 }))}
                      className="px-3 py-1.5 bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-bold text-xs rounded-lg flex items-center gap-1 shrink-0"
                    >
                      <span>Giro {currentRoundIdx + 2}</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {/* All Rounds in Pair Completed Banner */}
                {allRoundsInPairCompleted && (
                  <div className="p-2.5 bg-emerald-500/10 border border-emerald-500/30 rounded-xl flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-emerald-300 truncate">
                      Coppia {currentPairGroup.pairCode} completata
                    </span>
                    {activePairIndex < pairGroups.length - 1 ? (
                      <button
                        type="button"
                        onClick={() => setActiveTab(`pair-${activePairIndex + 1}`)}
                        className="px-3 py-1.5 bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-bold text-xs rounded-lg flex items-center gap-1 shrink-0"
                      >
                        <span>Coppia {pairGroups[activePairIndex + 1].pairCode}</span>
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    ) : standaloneItems.length > 0 ? (
                      <button
                        type="button"
                        onClick={() => setActiveTab(`single-${standaloneItems[0].logIndex}`)}
                        className="px-3 py-1.5 bg-violet-500 hover:bg-violet-400 text-zinc-950 font-bold text-xs rounded-lg flex items-center gap-1 shrink-0"
                      >
                        <span className="truncate max-w-[120px]">{standaloneItems[0].log.variantName}</span>
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    ) : activeSession.metconLog ? (
                      <button
                        type="button"
                        onClick={() => setActiveTab('metcon')}
                        className="px-3 py-1.5 bg-orange-500 hover:bg-orange-400 text-zinc-950 font-bold text-xs rounded-lg flex items-center gap-1 shrink-0"
                      >
                        <span>Metcon</span>
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setShowFinishConfirm(true)}
                        className="px-3 py-1.5 bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-bold text-xs rounded-lg flex items-center gap-1 shrink-0"
                      >
                        <span>Termina</span>
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Optional Collapsible 4-Round Summary Strip */}
              {showSecondaryDetails && (
                <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-2 w-full">
                  <div className="grid grid-cols-4 gap-1 w-full">
                    {Array.from({ length: maxRounds }).map((_, rIdx) => {
                      const pS = primaryLog.sets[rIdx];
                      const sS = secondaryLog?.sets[rIdx];
                      const bothDone = pS?.completed && (!sS || sS.completed);

                      return (
                        <button
                          key={rIdx}
                          type="button"
                          onClick={() => setPairActiveRound(curr => ({ ...curr, [activePairIndex]: rIdx }))}
                          className={`p-1.5 rounded-lg border text-left transition-colors min-w-0 ${
                            rIdx === currentRoundIdx
                              ? 'bg-zinc-800 border-emerald-400/70'
                              : bothDone
                              ? 'bg-emerald-950/20 border-emerald-500/30'
                              : 'bg-zinc-950/50 border-zinc-800/80'
                          }`}
                        >
                          <div className="flex items-center justify-between text-[10px] font-semibold text-zinc-400">
                            <span>G{rIdx + 1}</span>
                            {bothDone && <Check className="w-2.5 h-2.5 text-emerald-400 stroke-[3]" />}
                          </div>
                          <div className="text-[10px] font-mono text-zinc-200 truncate tabular-nums">
                            {pS
                              ? (() => {
                                  const pStripSem = classifyExerciseSemantics(
                                    pVariant || { id: primaryLog.variantId, name: primaryLog.variantName }
                                  );
                                  return pStripSem.metricKind === 'med_ball_reps' ||
                                    pStripSem.metricKind === 'bodyweight_non_ponderable'
                                    ? `${pS.actualReps ?? 0}r`
                                    : `${pS.actualWeight ?? 0}${pStripSem.displayExternalUnit}`;
                                })()
                              : '-'}
                          </div>
                          {sS && secondaryLog && (
                            <div className="text-[10px] font-mono text-amber-300 truncate tabular-nums">
                              {(() => {
                                const sStripSem = classifyExerciseSemantics(
                                  sVariant || { id: secondaryLog.variantId, name: secondaryLog.variantName }
                                );
                                return sStripSem.metricKind === 'med_ball_reps' ||
                                  sStripSem.metricKind === 'bodyweight_non_ponderable'
                                  ? `${sS.actualReps ?? 0}r`
                                  : `${sS.actualWeight ?? 0}${sStripSem.displayExternalUnit}`;
                              })()}
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* MODE 2: MATRIX VIEW (Grouped by Round) */}
          {viewMode === 'matrix' && (
            <div className="space-y-2.5 animate-in fade-in duration-150 w-full">
              <div className="text-[11px] text-zinc-400 px-1">
                Giri completi con 1° Fondamentale e 2° Metabolico:
              </div>

              {Array.from({ length: maxRounds }).map((_, rIdx) => {
                const pSet = primaryLog.sets[rIdx];
                const sSet = secondaryLog?.sets[rIdx];
                const roundDone = pSet?.completed && (!sSet || sSet.completed);

                return (
                  <div
                    key={rIdx}
                    className={`rounded-2xl border p-2.5 transition-all w-full ${
                      roundDone
                        ? 'bg-emerald-950/20 border-emerald-500/40'
                        : 'bg-zinc-900/90 border-zinc-800'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-xs font-bold text-zinc-300 flex items-center gap-1.5">
                        <span className="w-4 h-4 rounded bg-zinc-800 text-zinc-300 flex items-center justify-center text-[10px] font-bold">
                          {rIdx + 1}
                        </span>
                        Giro {rIdx + 1} di {maxRounds}
                      </span>
                      {roundDone && (
                        <span className="text-[10px] font-bold text-emerald-400 flex items-center gap-1">
                          <Check className="w-3 h-3 stroke-[3]" /> Completato
                        </span>
                      )}
                    </div>

                    {/* 1° Ex in Round (clean 2-row card so name never crushes steppers) */}
                    {pSet && (() => {
                      const pConstraints = getExerciseSetInputConstraints({
                        variant: pVariant || { id: primaryLog.variantId, name: primaryLog.variantName },
                        isFondamentale: primaryLog.isFondamentale
                      });
                      const pSemantics = pConstraints.semantics;
                      const pUnit = getLeftInputUnitLabel(pSemantics);
                      const pIsInterval =
                        pSemantics.isCardio ||
                        pSemantics.defaultUnit === 'metri' ||
                        pSemantics.defaultUnit === 'calorie';
                      const pRepsUnit = pSemantics.isIsometric ? 's' : pIsInterval ? 's/i' : 'r';
                      const pStep = pConstraints.primary.step;
                      const pBioMatrix = getBodyweightBiomechanics(pVariant || primaryLog.variantName, pSet.actualWeight ?? 0, userProfile);
                      return (
                      <div className="p-2.5 rounded-xl bg-zinc-950/70 border border-zinc-800/80 mb-2 space-y-2 w-full">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0 flex-1">
                            <span className="text-[10px] font-semibold text-emerald-400 shrink-0">1° Fond.</span>
                            <span className="text-xs font-semibold text-white truncate">{primaryLog.variantName}</span>
                            {pSemantics.supportsBodyweightBiomechanicsInUi && pBioMatrix.isBodyweight && (
                              <span className="text-[10px] font-mono text-emerald-400/90 shrink-0 tabular-nums">
                                · ~{pBioMatrix.effectiveLoadKg}kg
                              </span>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => toggleSetCompleted(activePairIndex, currentPairGroup.primaryLogIndex, rIdx)}
                            className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors shrink-0 ${
                              pSet.completed
                                ? 'bg-emerald-500 text-zinc-950'
                                : 'bg-zinc-800 text-zinc-400 hover:text-white border border-zinc-700'
                            }`}
                            aria-label={pSet.completed ? 'Serie completata' : 'Completa serie'}
                          >
                            <Check className="w-3.5 h-3.5 stroke-[3]" />
                          </button>
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          <div className="flex items-center bg-zinc-900 rounded-lg border border-zinc-800 p-0.5 min-w-0">
                            <button
                              type="button"
                              onClick={() => handleWeightChange(currentPairGroup.primaryLogIndex, rIdx, -pStep)}
                              className="w-7 h-8 rounded-md bg-zinc-800 hover:bg-zinc-700 text-xs font-bold text-zinc-200 flex items-center justify-center shrink-0"
                            >
                              -
                            </button>
                            <div className="flex items-baseline justify-center flex-1 min-w-0">
                              <EditableNumberInput
                                min={pConstraints.primary.min}
                                max={pConstraints.primary.max}
                                allowDecimal={pConstraints.primary.allowDecimal}
                                value={pSet.actualWeight ?? 0}
                                onChange={val => handleSetInlineWeight(currentPairGroup.primaryLogIndex, rIdx, val)}
                                ariaLabel={`Carico giro ${rIdx + 1}`}
                                className="w-full min-w-0 bg-transparent text-center text-xs font-bold font-mono text-white tabular-nums focus:outline-none py-0.5"
                              />
                              <span className="text-[10px] text-zinc-500 pr-1 shrink-0">{pUnit}</span>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleWeightChange(currentPairGroup.primaryLogIndex, rIdx, +pStep)}
                              className="w-7 h-8 rounded-md bg-zinc-800 hover:bg-zinc-700 text-xs font-bold text-zinc-200 flex items-center justify-center shrink-0"
                            >
                              +
                            </button>
                          </div>

                          <div className="flex items-center bg-zinc-900 rounded-lg border border-zinc-800 p-0.5 min-w-0">
                            <button
                              type="button"
                              onClick={() => handleRepsChange(currentPairGroup.primaryLogIndex, rIdx, -1)}
                              className="w-7 h-8 rounded-md bg-zinc-800 hover:bg-zinc-700 text-xs font-bold text-zinc-200 flex items-center justify-center shrink-0"
                            >
                              -
                            </button>
                            <div className="flex items-baseline justify-center flex-1 min-w-0">
                              <EditableNumberInput
                                min={pConstraints.secondary.min}
                                max={pConstraints.secondary.max}
                                allowDecimal={pConstraints.secondary.allowDecimal}
                                value={pSet.actualReps ?? 0}
                                onChange={val => handleSetInlineReps(currentPairGroup.primaryLogIndex, rIdx, val)}
                                ariaLabel={`${pSemantics.isIsometric ? 'Durata (sec)' : pIsInterval ? 'Serie / Intervalli' : 'Ripetizioni'} giro ${rIdx + 1}`}
                                className="w-full min-w-0 bg-transparent text-center text-xs font-bold font-mono text-white tabular-nums focus:outline-none py-0.5"
                              />
                              <span className="text-[10px] text-zinc-500 pr-1 shrink-0">{pRepsUnit}</span>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleRepsChange(currentPairGroup.primaryLogIndex, rIdx, +1)}
                              className="w-7 h-8 rounded-md bg-zinc-800 hover:bg-zinc-700 text-xs font-bold text-zinc-200 flex items-center justify-center shrink-0"
                            >
                              +
                            </button>
                          </div>
                        </div>
                      </div>
                      );
                    })()}

                    {/* 2° Ex in Round (clean 2-row card) */}
                    {sSet && currentPairGroup.secondaryLogIndex !== undefined && (() => {
                      const sConstraints = secondaryLog
                        ? getExerciseSetInputConstraints({
                            variant: sVariant || { id: secondaryLog.variantId, name: secondaryLog.variantName },
                            isFondamentale: secondaryLog.isFondamentale
                          })
                        : null;
                      const sSemantics = sConstraints?.semantics ?? null;
                      const sUnit = sSemantics ? getLeftInputUnitLabel(sSemantics) : 'kg';
                      const sIsInterval = Boolean(
                        sSemantics &&
                          (sSemantics.isCardio ||
                            sSemantics.defaultUnit === 'metri' ||
                            sSemantics.defaultUnit === 'calorie')
                      );
                      const sRepsUnit = sSemantics?.isIsometric ? 's' : sIsInterval ? 's/i' : 'r';
                      const sStep = sConstraints?.primary.step ?? 2;
                      const sBioMatrix = secondaryLog
                        ? getBodyweightBiomechanics(sVariant || secondaryLog.variantName, sSet.actualWeight ?? 0, userProfile)
                        : null;
                      return (
                      <div className="p-2.5 rounded-xl bg-zinc-950/70 border border-zinc-800/80 space-y-2 w-full">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0 flex-1">
                            <span className="text-[10px] font-semibold text-amber-400 shrink-0">2° Metab.</span>
                            <span className="text-xs font-semibold text-white truncate">{secondaryLog?.variantName}</span>
                            {sSemantics?.supportsBodyweightBiomechanicsInUi && sBioMatrix?.isBodyweight && (
                              <span className="text-[10px] font-mono text-amber-400/90 shrink-0 tabular-nums">
                                · ~{sBioMatrix.effectiveLoadKg}kg
                              </span>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => toggleSetCompleted(activePairIndex, currentPairGroup.secondaryLogIndex!, rIdx)}
                            className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors shrink-0 ${
                              sSet.completed
                                ? 'bg-amber-500 text-zinc-950'
                                : 'bg-zinc-800 text-zinc-400 hover:text-white border border-zinc-700'
                            }`}
                            aria-label={sSet.completed ? 'Serie completata' : 'Completa serie'}
                          >
                            <Check className="w-3.5 h-3.5 stroke-[3]" />
                          </button>
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          <div className="flex items-center bg-zinc-900 rounded-lg border border-zinc-800 p-0.5 min-w-0">
                            <button
                              type="button"
                              onClick={() => handleWeightChange(currentPairGroup.secondaryLogIndex!, rIdx, -sStep)}
                              className="w-7 h-8 rounded-md bg-zinc-800 hover:bg-zinc-700 text-xs font-bold text-zinc-200 flex items-center justify-center shrink-0"
                            >
                              -
                            </button>
                            <div className="flex items-baseline justify-center flex-1 min-w-0">
                              <EditableNumberInput
                                min={sConstraints?.primary.min ?? 0}
                                max={sConstraints?.primary.max ?? 500}
                                allowDecimal={sConstraints?.primary.allowDecimal ?? true}
                                value={sSet.actualWeight ?? 0}
                                onChange={val => handleSetInlineWeight(currentPairGroup.secondaryLogIndex!, rIdx, val)}
                                ariaLabel={`Carico metabolico giro ${rIdx + 1}`}
                                className="w-full min-w-0 bg-transparent text-center text-xs font-bold font-mono text-white tabular-nums focus:outline-none py-0.5"
                              />
                              <span className="text-[10px] text-zinc-500 pr-1 shrink-0">{sUnit}</span>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleWeightChange(currentPairGroup.secondaryLogIndex!, rIdx, +sStep)}
                              className="w-7 h-8 rounded-md bg-zinc-800 hover:bg-zinc-700 text-xs font-bold text-zinc-200 flex items-center justify-center shrink-0"
                            >
                              +
                            </button>
                          </div>

                          <div className="flex items-center bg-zinc-900 rounded-lg border border-zinc-800 p-0.5 min-w-0">
                            <button
                              type="button"
                              onClick={() => handleRepsChange(currentPairGroup.secondaryLogIndex!, rIdx, -1)}
                              className="w-7 h-8 rounded-md bg-zinc-800 hover:bg-zinc-700 text-xs font-bold text-zinc-200 flex items-center justify-center shrink-0"
                            >
                              -
                            </button>
                            <div className="flex items-baseline justify-center flex-1 min-w-0">
                              <EditableNumberInput
                                min={sConstraints?.secondary.min ?? 0}
                                max={sConstraints?.secondary.max ?? 200}
                                allowDecimal={sConstraints?.secondary.allowDecimal ?? false}
                                value={sSet.actualReps ?? 0}
                                onChange={val => handleSetInlineReps(currentPairGroup.secondaryLogIndex!, rIdx, val)}
                                ariaLabel={`${sSemantics?.isIsometric ? 'Durata (sec)' : sIsInterval ? 'Serie / Intervalli' : 'Ripetizioni'} metabolico giro ${rIdx + 1}`}
                                className="w-full min-w-0 bg-transparent text-center text-xs font-bold font-mono text-white tabular-nums focus:outline-none py-0.5"
                              />
                              <span className="text-[10px] text-zinc-500 pr-1 shrink-0">{sRepsUnit}</span>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleRepsChange(currentPairGroup.secondaryLogIndex!, rIdx, +1)}
                              className="w-7 h-8 rounded-md bg-zinc-800 hover:bg-zinc-700 text-xs font-bold text-zinc-200 flex items-center justify-center shrink-0"
                            >
                              +
                            </button>
                          </div>
                        </div>
                      </div>
                      );
                    })()}
                  </div>
                );
              })}
            </div>
          )}

          {/* Pair Navigation Footer */}
          <div className="flex items-center justify-between gap-2 pt-1 w-full">
            {activePairIndex > 0 ? (
              <button
                type="button"
                onClick={() => setActiveTab(`pair-${activePairIndex - 1}`)}
                className="py-2 px-3 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 rounded-xl text-xs font-bold text-zinc-300 flex items-center gap-1 shrink-0"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Coppia {pairGroups[activePairIndex - 1].pairCode}</span>
              </button>
            ) : <div />}

            {activePairIndex < pairGroups.length - 1 ? (
              <button
                type="button"
                onClick={() => setActiveTab(`pair-${activePairIndex + 1}`)}
                className="py-2 px-3 bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 rounded-xl text-xs font-bold text-white flex items-center gap-1 shrink-0"
              >
                <span>Coppia {pairGroups[activePairIndex + 1].pairCode}</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            ) : standaloneItems.length > 0 ? (
              <button
                type="button"
                onClick={() => setActiveTab(`single-${standaloneItems[0].logIndex}`)}
                className="py-2 px-3 bg-violet-500/20 hover:bg-violet-500/30 border border-violet-500/40 rounded-xl text-xs font-bold text-violet-300 flex items-center gap-1 shrink-0"
              >
                <Dumbbell className="w-3.5 h-3.5" />
                <span>Esercizi Singoli</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            ) : activeSession.metconLog ? (
              <button
                type="button"
                onClick={() => setActiveTab('metcon')}
                className="py-2 px-3 bg-orange-500/20 hover:bg-orange-500/30 border border-orange-500/40 rounded-xl text-xs font-bold text-orange-300 flex items-center gap-1 shrink-0"
              >
                <Flame className="w-3.5 h-3.5 fill-current" />
                <span>Metcon</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setShowFinishConfirm(true)}
                className="py-2 px-3 bg-emerald-500 hover:bg-emerald-400 text-zinc-950 rounded-xl text-xs font-black flex items-center gap-1 shadow-md shrink-0"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Termina</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* STANDALONE SINGLE EXERCISE / PROGRESSION VIEW (Zero-Scroll Focus Architecture) */}
      {activeTab.startsWith('single-') && activeStandaloneItem && (() => {
        const sLog = activeStandaloneItem.log;
        const sIdx = activeStandaloneItem.logIndex;
        const sVar = variants.find(v => v.id === sLog.variantId);
        const sStats = variantWeights[sLog.variantId];
        const muscleMeta = sVar ? MUSCLE_GROUPS[sVar.muscleGroup] : null;
        const resolvedStandaloneVar = sVar || {
          id: sLog.variantId,
          name: sLog.variantName
        };
        const matchedProgLift =
          isProgressionSession && activeProgression
            ? activeProgression.lifts.find(l => l.variantId === sLog.variantId)
            : undefined;
        const progStepOverride =
          isProgressionSession && matchedProgLift && progressionMeta
            ? getEffectiveRoundingStep(
                computeWorkingReferenceMax(
                  matchedProgLift,
                  progressionMeta.weekNumber,
                  progressionMeta.totalWeeks
                ),
                matchedProgLift.stepKg,
                matchedProgLift.roundingMode || 'auto'
              )
            : undefined;
        const sConstraints = getExerciseSetInputConstraints({
          variant: resolvedStandaloneVar,
          isFondamentale: sLog.isFondamentale,
          stepOverride: progStepOverride
        });
        const stepKg = sConstraints.primary.step;
        const doneCount = sLog.sets.filter(s => s.completed).length;
        const allDone = sLog.sets.length > 0 && doneCount === sLog.sets.length;
        const isConfirmingDelete = confirmRemoveStandaloneIdx === sIdx;
        const currentStandalonePos = standaloneItems.findIndex(i => i.logIndex === sIdx);
        const prevStandalone = currentStandalonePos > 0 ? standaloneItems[currentStandalonePos - 1] : null;
        const nextStandalone =
          currentStandalonePos !== -1 && currentStandalonePos + 1 < standaloneItems.length
            ? standaloneItems[currentStandalonePos + 1]
            : null;
        const sSummary = getVariantSummaryMetrics({
          variant: resolvedStandaloneVar,
          stats: sStats,
          userProfile,
          prsResetAt
        });

        return (
          <div className="space-y-2.5 w-full">
            {/* Compact Unboxed Exercise Header Bar (Always visible above the fold!) */}
            <div className="flex items-start justify-between gap-2 px-0.5">
              <div className="min-w-0 flex-1">
                <h2 className="text-lg font-bold text-white leading-tight truncate">
                  {sLog.variantName}
                </h2>
                <div className="flex items-center gap-2 text-[11px] text-zinc-400 mt-0.5 tabular-nums flex-wrap">
                  {muscleMeta && <span>{muscleMeta.shortLabel}</span>}
                  {muscleMeta && <span className="text-zinc-700">·</span>}
                  {sSummary.isBwStrength && sSummary.bodyMassMovedKg !== null && (
                    <button
                      type="button"
                      onClick={() => setShowBiometricsModal(true)}
                      className="text-emerald-400 hover:text-emerald-300 font-medium underline decoration-emerald-500/40 underline-offset-2"
                    >
                      C.L. ~{sSummary.bodyMassMovedKg} kg ({userProfile.weightKg}kg·{userProfile.heightCm}cm)
                    </button>
                  )}
                  {sSummary.isBwStrength && sSummary.bodyMassMovedKg !== null && (
                    <span className="text-zinc-700">·</span>
                  )}
                  <span className="text-amber-400 font-medium">
                    {sSummary.isIsometric && sSummary.hasUsablePerformance && sSummary.lastReps !== null
                      ? `Tenuta ${sSummary.lastReps} s`
                      : `PR ${sSummary.hasUsablePerformance && sSummary.prValueText ? sSummary.prValueText : '--'}`}
                  </span>
                  <span className="text-zinc-700">·</span>
                  <span>
                    {doneCount}/{sLog.sets.length} serie
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0 pt-0.5">
                {/* Focus / Tutte Segmented Toggle */}
                <div className="flex items-center bg-zinc-900 p-0.5 rounded-lg border border-zinc-800">
                  <button
                    type="button"
                    onClick={() => setViewMode('focus')}
                    className={`px-2 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                      viewMode === 'focus'
                        ? isProgressionSession
                          ? 'bg-emerald-500 text-zinc-950'
                          : 'bg-violet-500 text-zinc-950'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    Focus
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('matrix')}
                    className={`px-2 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                      viewMode === 'matrix'
                        ? isProgressionSession
                          ? 'bg-emerald-500 text-zinc-950'
                          : 'bg-violet-500 text-zinc-950'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    Tutte
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    setSelectedVariantModal({
                      isOpen: true,
                      exerciseIndex: sIdx,
                      currentVariantId: sLog.variantId,
                      pattern: sVar?.parentPattern || '',
                      mode: 'swap'
                    })
                  }
                  className="w-8 h-8 text-zinc-400 hover:text-white bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 rounded-lg flex items-center justify-center transition-colors"
                  title="Cambia esercizio"
                  aria-label="Cambia esercizio"
                >
                  <ArrowRightLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (doneCount > 0) {
                      setConfirmRemoveStandaloneIdx(isConfirmingDelete ? null : sIdx);
                    } else {
                      handleRemoveStandaloneExercise(sIdx);
                    }
                  }}
                  className="w-8 h-8 text-zinc-500 hover:text-red-400 bg-zinc-900 hover:bg-red-500/10 border border-zinc-800 rounded-lg flex items-center justify-center transition-colors"
                  title="Rimuovi esercizio"
                  aria-label="Rimuovi esercizio"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Inline Remove Confirmation if sets already completed */}
            {isConfirmingDelete && (
              <div className="p-2.5 bg-red-950/35 border border-red-500/35 rounded-xl flex items-center justify-between gap-2 text-xs">
                <span className="text-red-200 font-medium text-[11px]">
                  Rimuovere esercizio e le {doneCount} serie completate?
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setConfirmRemoveStandaloneIdx(null)}
                    className="px-2.5 py-1 rounded-lg bg-zinc-800 text-zinc-300 text-[11px] font-medium"
                  >
                    Annulla
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRemoveStandaloneExercise(sIdx)}
                    className="px-2.5 py-1 rounded-lg bg-red-500 text-white text-[11px] font-semibold"
                  >
                    Rimuovi
                  </button>
                </div>
              </div>
            )}

            {/* MODE 1 (Focus): Zero-Scroll Active Set Hero Card */}
            {viewMode === 'focus' && (() => {
              const activeSetIdx = Math.min(Math.max(0, sLog.sets.length - 1), Math.max(0, standaloneActiveSet[sIdx] ?? 0));
              const activeSet = sLog.sets[activeSetIdx] || sLog.sets[0];
              if (!activeSet) return null;

              const safeActualWeight = activeSet.actualWeight ?? activeSet.targetWeight;
              const safeActualReps = activeSet.actualReps ?? activeSet.targetReps;
              const weightDiff = Math.round((safeActualWeight - activeSet.targetWeight) * 100) / 100;
              const repsDiff = safeActualReps - activeSet.targetReps;
              const isExact = weightDiff === 0 && repsDiff === 0;
              const isAbove =
                !isExact &&
                safeActualWeight * safeActualReps >=
                  activeSet.targetWeight * activeSet.targetReps &&
                weightDiff >= 0 &&
                repsDiff >= 0;

              return (
                <div className="space-y-2.5 w-full">
                  {/* Compact Series Stepper Strip */}
                  <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none py-0.5">
                    {sLog.sets.map((st, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setStandaloneActiveSet(curr => ({ ...curr, [sIdx]: idx }))}
                        className={`h-8 px-2.5 rounded-lg border text-xs font-semibold flex items-center gap-1 shrink-0 transition-all tabular-nums ${
                          idx === activeSetIdx
                            ? isProgressionSession
                              ? 'bg-zinc-800 border-emerald-400 text-white apple3d:border-emerald-500 apple3d:ring-2 apple3d:ring-emerald-500/25 apple3d:text-emerald-700'
                              : 'bg-zinc-800 border-violet-400 text-white apple3d:border-violet-500 apple3d:ring-2 apple3d:ring-violet-500/25 apple3d:text-violet-700'
                            : st.completed
                            ? 'bg-emerald-950/30 border-emerald-500/40 text-emerald-300'
                            : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:border-zinc-700'
                        }`}
                      >
                        {st.completed && <Check className="w-3 h-3 text-emerald-400 stroke-[3]" />}
                        <span>
                          S{st.setNumber}
                          {st.targetPercent ? ` · ${st.targetPercent}%` : ''}
                        </span>
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => handleAddStandaloneSet(sIdx)}
                      className="h-8 px-2.5 rounded-lg border border-dashed border-zinc-700 bg-zinc-900/50 hover:border-violet-500/60 text-zinc-300 hover:text-violet-300 text-xs font-medium flex items-center gap-1 shrink-0"
                      title="Aggiungi una nuova serie"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Serie</span>
                    </button>
                  </div>

                  {/* Hero Active Set Card */}
                  <div
                    className={`p-3.5 rounded-2xl border space-y-3 w-full box-border apple3d:ring-1 apple3d:ring-black/[0.04] ${
                      activeSet.completed
                        ? 'bg-emerald-950/20 border-emerald-500/45'
                        : 'bg-zinc-900 border-zinc-800'
                    }`}
                  >
                    {/* Card Top Row: Set Counter + Rest Trigger */}
                    <div className="flex items-center justify-between gap-2 pb-2 border-b border-zinc-800/80">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className={`text-xs font-bold tabular-nums shrink-0 ${
                            isProgressionSession ? 'text-emerald-400' : 'text-violet-400'
                          }`}
                        >
                          Serie {activeSet.setNumber} di {sLog.sets.length}
                        </span>
                        {activeSet.setLabel && (
                          <span className="text-xs text-zinc-500 truncate">
                            · {activeSet.setLabel}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {sLog.sets.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveStandaloneSet(sIdx, activeSetIdx)}
                            className="w-7 h-7 text-zinc-500 hover:text-red-400 rounded-lg hover:bg-zinc-800 flex items-center justify-center"
                            title={`Elimina Serie ${activeSet.setNumber}`}
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            startRestTimer(
                              progressionMeta?.restSec || (sLog.isFondamentale ? 120 : 90),
                              `Recupero ${sLog.variantName}`,
                              activeSetIdx + 1 < sLog.sets.length
                                ? `Serie ${activeSetIdx + 2} • ${sLog.variantName}`
                                : undefined
                            )
                          }
                          className="h-7 px-2.5 text-[11px] font-semibold text-zinc-300 hover:text-emerald-400 bg-zinc-800/90 rounded-lg border border-zinc-700/80 flex items-center gap-1"
                        >
                          <Timer className="w-3 h-3 text-emerald-400" />
                          <span>Riposo</span>
                        </button>
                      </div>
                    </div>

                    {/* Compact Single-Band Prescribed Target (Progression Mode) */}
                    {(isProgressionSession || activeSet.targetPercent !== undefined) && (
                      <div className="px-3 py-2 rounded-xl bg-zinc-950/90 border border-zinc-800/90 flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
                        <div className="flex items-center gap-2 min-w-0">
                          <Target className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                          <div className="min-w-0">
                            <span className="text-[10px] text-zinc-500 block leading-none">
                              Previsto
                            </span>
                            <div className="text-sm font-mono font-bold text-white tabular-nums mt-0.5 truncate">
                              {activeSet.targetPercent ? (
                                <span className="text-emerald-400 mr-1.5">{activeSet.targetPercent}%</span>
                              ) : null}
                              <span>
                                {activeSet.targetWeight} {sSummary.isNonPonderableReps ? 'kg' : sSummary.displayExternalUnit} × {activeSet.targetReps}
                                {sSummary.isIsometric ? 's' : ''}
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0 ml-auto">
                          {isExact ? (
                            <span className="text-xs font-semibold text-emerald-400">
                              In target ✓
                            </span>
                          ) : (
                            <>
                              <span
                                className={`text-xs font-mono font-semibold tabular-nums ${
                                  isAbove ? 'text-cyan-400' : 'text-amber-400'
                                }`}
                              >
                                {weightDiff !== 0
                                  ? `${weightDiff > 0 ? '+' : ''}${weightDiff}${sSummary.isNonPonderableReps ? 'kg' : sSummary.displayExternalUnit} `
                                  : ''}
                                {repsDiff !== 0
                                  ? `${repsDiff > 0 ? '+' : ''}${repsDiff}${sSummary.isIsometric ? 's' : 'r'}`
                                  : ''}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleResetSetToPrescribed(sIdx, activeSetIdx)}
                                className="text-[11px] text-zinc-400 hover:text-white underline underline-offset-2"
                              >
                                Reset
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Clean Labeled Inline Weight & Reps Inputs (Zero Overlap, Direct Typing!) */}
                    {(() => {
                      const activeBio = getBodyweightBiomechanics(
                        sVar || sLog.variantName,
                        activeSet.actualWeight ?? 0,
                        userProfile
                      );
                      const sInputUnit = getLeftInputUnitLabel(sConstraints.semantics);
                      const externalLoadLabel =
                        sSummary.isBwStrength
                          ? `Zavorra (Tot ~${activeBio.effectiveLoadKg}kg)`
                          : sSummary.displayExternalUnit === 'cal'
                          ? 'Calorie (cal)'
                          : sSummary.displayExternalUnit === 'm'
                          ? 'Distanza (m)'
                          : sSummary.displayExternalUnit === 'kg/lato'
                          ? 'Carico (kg/lato)'
                          : sSummary.isMedBallReps
                          ? 'Attrezzo (kg)'
                          : sSummary.isNonPonderableReps
                          ? 'Carico agg. (kg)'
                          : 'Carico (kg)';
                      return (
                    <div className="grid grid-cols-2 gap-2.5 w-full">
                      <div className="space-y-1">
                        <label className="block text-[11px] font-medium text-zinc-400 px-0.5 truncate">
                          {externalLoadLabel}
                        </label>
                        <div className="flex items-center bg-zinc-950 rounded-xl border border-zinc-700/80 focus-within:border-emerald-500/80 p-0.5 transition-colors">
                          <button
                            type="button"
                            onClick={() => handleWeightChange(sIdx, activeSetIdx, -stepKg)}
                            className="w-9 h-10 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-zinc-200 flex items-center justify-center active:scale-95 shrink-0"
                            aria-label="Diminuisci peso"
                          >
                            <Minus className="w-4 h-4" />
                          </button>
                          <EditableNumberInput
                            min={sConstraints.primary.min}
                            max={sConstraints.primary.max}
                            allowDecimal={sConstraints.primary.allowDecimal}
                            value={activeSet.actualWeight ?? 0}
                            onChange={val => handleSetInlineWeight(sIdx, activeSetIdx, val)}
                            ariaLabel={`Carico ${sLog.variantName} in ${sInputUnit}`}
                            className="w-full min-w-0 bg-transparent text-center text-lg font-bold font-mono text-white tabular-nums focus:outline-none py-1"
                          />
                          <button
                            type="button"
                            onClick={() => handleWeightChange(sIdx, activeSetIdx, +stepKg)}
                            className="w-9 h-10 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-zinc-200 flex items-center justify-center active:scale-95 shrink-0"
                            aria-label="Aumenta peso"
                          >
                            <Plus className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      <div className="space-y-1">
                        <label className="block text-[11px] font-medium text-zinc-400 px-0.5">
                          {activeBio.isIsometric || sVar?.defaultUnit === 'secondi'
                            ? 'Durata (sec)'
                            : sSummary.isCardio ||
                              sVar?.defaultUnit === 'metri' ||
                              sVar?.defaultUnit === 'calorie'
                            ? 'Serie / Intervalli'
                            : 'Ripetizioni'}
                        </label>
                        <div className="flex items-center bg-zinc-950 rounded-xl border border-zinc-700/80 focus-within:border-emerald-500/80 p-0.5 transition-colors">
                          <button
                            type="button"
                            onClick={() => handleRepsChange(sIdx, activeSetIdx, -1)}
                            className="w-9 h-10 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-zinc-200 flex items-center justify-center active:scale-95 shrink-0"
                            aria-label="Diminuisci ripetizioni"
                          >
                            <Minus className="w-4 h-4" />
                          </button>
                          <EditableNumberInput
                            min={sConstraints.secondary.min}
                            max={sConstraints.secondary.max}
                            allowDecimal={sConstraints.secondary.allowDecimal}
                            value={activeSet.actualReps ?? 0}
                            onChange={val => handleSetInlineReps(sIdx, activeSetIdx, val)}
                            ariaLabel={
                              activeBio.isIsometric || sVar?.defaultUnit === 'secondi'
                                ? 'Durata (secondi)'
                                : sSummary.isCardio ||
                                  sVar?.defaultUnit === 'metri' ||
                                  sVar?.defaultUnit === 'calorie'
                                ? 'Serie / Intervalli'
                                : 'Ripetizioni eseguite'
                            }
                            className="w-full min-w-0 bg-transparent text-center text-lg font-bold font-mono text-white tabular-nums focus:outline-none py-1"
                          />
                          <button
                            type="button"
                            onClick={() => handleRepsChange(sIdx, activeSetIdx, +1)}
                            className="w-9 h-10 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-zinc-200 flex items-center justify-center active:scale-95 shrink-0"
                            aria-label="Aumenta ripetizioni"
                          >
                            <Plus className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    </div>
                      );
                    })()}

                    {/* Primary Confirm Set & Rest CTA */}
                    <button
                      type="button"
                      onClick={() => toggleStandaloneSetCompleted(sIdx, activeSetIdx)}
                      className={`w-full h-12 rounded-xl font-bold text-sm flex items-center justify-center gap-2 transition-all active:scale-[0.99] ${
                        activeSet.completed
                          ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/40'
                          : isProgressionSession
                          ? 'bg-emerald-500 hover:bg-emerald-400 text-zinc-950'
                          : 'bg-violet-500 hover:bg-violet-400 text-zinc-950'
                      }`}
                    >
                      <CheckCircle2 className="w-4 h-4 stroke-[2.5]" />
                      <span>
                        {activeSet.completed
                          ? 'Completata · Tocca per modificare'
                          : `Conferma Serie ${activeSet.setNumber} · Avvia Riposo`}
                      </span>
                    </button>
                  </div>
                </div>
              );
            })()}

            {/* MODE 2 (Tutte): Compact Full Dynamic Sets List with Inline Editing */}
            {viewMode === 'matrix' && (
              <div className="space-y-2 w-full">
                {sLog.sets.map((set, setIdx) => (
                  <div
                    key={setIdx}
                    className={`p-2.5 rounded-2xl border transition-colors w-full box-border ${
                      set.completed
                        ? 'bg-emerald-950/20 border-emerald-500/45'
                        : 'bg-zinc-900 border-zinc-800'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`text-xs font-bold tabular-nums ${
                            set.completed || isProgressionSession ? 'text-emerald-400' : 'text-violet-400'
                          }`}
                        >
                          Serie {set.setNumber}
                        </span>
                        {(isProgressionSession || set.targetPercent !== undefined) && (
                          <span className="text-[11px] font-mono text-zinc-500 tabular-nums truncate">
                            Prev. {set.targetPercent ? `${set.targetPercent}% · ` : ''}
                            {set.targetWeight} {sSummary.isNonPonderableReps ? 'kg' : sSummary.displayExternalUnit}×{set.targetReps}
                            {sSummary.isIsometric ? 's' : ''}
                          </span>
                        )}
                      </div>

                      {sLog.sets.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleRemoveStandaloneSet(sIdx, setIdx)}
                          className="p-1 text-zinc-500 hover:text-red-400 rounded-lg hover:bg-zinc-800 shrink-0"
                          title={`Elimina Serie ${set.setNumber}`}
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 w-full">
                      <div className="flex items-center bg-zinc-950 rounded-xl border border-zinc-800 p-0.5 flex-[1.2] min-w-0">
                        <button
                          type="button"
                          onClick={() => handleWeightChange(sIdx, setIdx, -stepKg)}
                          className="w-8 h-8 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-zinc-200 flex items-center justify-center shrink-0"
                          aria-label="Diminuisci peso"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <div className="flex items-baseline justify-center flex-1 min-w-0">
                          <EditableNumberInput
                            min={sConstraints.primary.min}
                            max={sConstraints.primary.max}
                            allowDecimal={sConstraints.primary.allowDecimal}
                            value={set.actualWeight ?? 0}
                            onChange={val => handleSetInlineWeight(sIdx, setIdx, val)}
                            ariaLabel={`Carico serie ${set.setNumber}`}
                            className="w-full min-w-0 bg-transparent text-center text-sm font-bold font-mono text-white tabular-nums focus:outline-none py-0.5"
                          />
                          <span className="text-[10px] text-zinc-500 pr-1 shrink-0">
                            {getLeftInputUnitLabel(sConstraints.semantics)}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleWeightChange(sIdx, setIdx, +stepKg)}
                          className="w-8 h-8 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-zinc-200 flex items-center justify-center shrink-0"
                          aria-label="Aumenta peso"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>

                      <div className="flex items-center bg-zinc-950 rounded-xl border border-zinc-800 p-0.5 flex-1 min-w-0">
                        <button
                          type="button"
                          onClick={() => handleRepsChange(sIdx, setIdx, -1)}
                          className="w-8 h-8 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-zinc-200 flex items-center justify-center shrink-0"
                          aria-label="Diminuisci ripetizioni"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <div className="flex items-baseline justify-center flex-1 min-w-0">
                          <EditableNumberInput
                            min={sConstraints.secondary.min}
                            max={sConstraints.secondary.max}
                            allowDecimal={sConstraints.secondary.allowDecimal}
                            value={set.actualReps ?? 0}
                            onChange={val => handleSetInlineReps(sIdx, setIdx, val)}
                            ariaLabel={`${
                              sSummary.isIsometric || sVar?.defaultUnit === 'secondi'
                                ? 'Durata'
                                : sSummary.isCardio ||
                                  sVar?.defaultUnit === 'metri' ||
                                  sVar?.defaultUnit === 'calorie'
                                ? 'Serie / Intervalli'
                                : 'Ripetizioni'
                            } serie ${set.setNumber}`}
                            className="w-full min-w-0 bg-transparent text-center text-sm font-bold font-mono text-white tabular-nums focus:outline-none py-0.5"
                          />
                          <span className="text-[10px] text-zinc-500 pr-1 shrink-0">
                            {sSummary.isIsometric
                              ? 's'
                              : sSummary.isCardio ||
                                sVar?.defaultUnit === 'metri' ||
                                sVar?.defaultUnit === 'calorie'
                              ? 's/i'
                              : 'r'}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRepsChange(sIdx, setIdx, +1)}
                          className="w-8 h-8 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-zinc-200 flex items-center justify-center shrink-0"
                          aria-label="Aumenta ripetizioni"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => toggleStandaloneSetCompleted(sIdx, setIdx)}
                        className={`w-10 h-9 rounded-xl flex items-center justify-center transition-colors shrink-0 ${
                          set.completed
                            ? 'bg-emerald-500 text-zinc-950'
                            : 'bg-zinc-800 text-zinc-400 hover:text-white border border-zinc-700'
                        }`}
                        aria-label={set.completed ? 'Serie completata' : 'Completa serie'}
                      >
                        <Check className="w-4 h-4 stroke-[3]" />
                      </button>
                    </div>
                  </div>
                ))}

                <button
                  type="button"
                  onClick={() => handleAddStandaloneSet(sIdx)}
                  className="w-full h-10 bg-zinc-900 hover:bg-zinc-800 border border-dashed border-zinc-700 rounded-xl text-xs font-semibold text-zinc-300 flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Aggiungi Serie {sLog.sets.length + 1}</span>
                </button>
              </div>
            )}

            {allDone && (
              <div className="px-3 py-2 bg-emerald-500/10 border border-emerald-500/35 rounded-xl flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0 text-xs font-semibold text-emerald-300">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span className="truncate">Esercizio completato ({doneCount} serie)</span>
                </div>
                {nextStandalone ? (
                  <button
                    type="button"
                    onClick={() => setActiveTab(`single-${nextStandalone.logIndex}`)}
                    className="px-2.5 py-1 bg-emerald-500 text-zinc-950 font-bold text-xs rounded-lg shrink-0 flex items-center gap-1"
                  >
                    <span>Avanti</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowFinishConfirm(true)}
                    className="px-2.5 py-1 bg-emerald-500 text-zinc-950 font-bold text-xs rounded-lg shrink-0"
                  >
                    Termina
                  </button>
                )}
              </div>
            )}

            {/* Compact Single-Row Utility & Exercise Switch Footer */}
            <div className="flex items-center justify-between gap-2 pt-0.5 w-full">
              {prevStandalone ? (
                <button
                  type="button"
                  onClick={() => setActiveTab(`single-${prevStandalone.logIndex}`)}
                  className="h-9 px-3 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 rounded-xl text-xs font-semibold text-zinc-300 flex items-center gap-1 min-w-0 max-w-[42%]"
                >
                  <ChevronLeft className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{prevStandalone.log.variantName}</span>
                </button>
              ) : pairGroups.length > 0 ? (
                <button
                  type="button"
                  onClick={() => setActiveTab(`pair-${pairGroups.length - 1}`)}
                  className="h-9 px-3 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 rounded-xl text-xs font-semibold text-zinc-300 flex items-center gap-1 shrink-0"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span>Coppia {pairGroups[pairGroups.length - 1].pairCode}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={openAddStandaloneModal}
                  className="h-9 px-3 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 rounded-xl text-xs font-semibold text-zinc-300 flex items-center gap-1 shrink-0"
                >
                  <Plus className="w-3.5 h-3.5 text-violet-400" />
                  <span>Altro singolo</span>
                </button>
              )}

              {nextStandalone ? (
                <button
                  type="button"
                  onClick={() => setActiveTab(`single-${nextStandalone.logIndex}`)}
                  className="h-9 px-3 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 rounded-xl text-xs font-semibold text-white flex items-center gap-1 min-w-0 max-w-[52%]"
                >
                  <span className="truncate">{nextStandalone.log.variantName}</span>
                  <ChevronRight className="w-3.5 h-3.5 shrink-0 text-emerald-400" />
                </button>
              ) : activeSession.metconLog ? (
                <button
                  type="button"
                  onClick={() => setActiveTab('metcon')}
                  className="h-9 px-3 bg-orange-500/15 hover:bg-orange-500/25 border border-orange-500/35 rounded-xl text-xs font-semibold text-orange-300 flex items-center gap-1 shrink-0"
                >
                  <Flame className="w-3.5 h-3.5" />
                  <span>Metcon</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={openAddStandaloneModal}
                  className="h-9 px-3 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 rounded-xl text-xs font-semibold text-zinc-300 flex items-center gap-1 shrink-0"
                >
                  <Plus className="w-3.5 h-3.5 text-violet-400" />
                  <span>Altro singolo</span>
                </button>
              )}
            </div>
          </div>
        );
      })()}

      {/* METCON SECTION TAB */}
      {activeTab === 'metcon' && (
        <div className="space-y-3 animate-in fade-in duration-150 w-full">
          {activeSession.metconLog ? (
            <MetconSection
              metconLog={activeSession.metconLog}
              onUpdate={updater =>
                updateActiveSession(prev => {
                  if (!prev.metconLog) return prev;
                  const next = updater(prev.metconLog);
                  const isResetOrSkipped =
                    next.executionStatus === 'skipped' &&
                    !hasMetconExecutionProgress(next);
                  const nextStatus: ActivityExecutionStatus = isResetOrSkipped
                    ? 'skipped'
                    : resolveMetconExecutionStatus(next);
                  return {
                    ...prev,
                    metconLog: {
                      ...next,
                      executionStatus: nextStatus
                    }
                  };
                })
              }
              onOpenCustomizer={() => setShowMetconModal(true)}
            />
          ) : (
            <div className="bg-zinc-900 border border-zinc-800 rounded-3xl p-5 text-center space-y-3 w-full">
              <div className="w-12 h-12 rounded-2xl bg-orange-500/20 text-orange-400 flex items-center justify-center mx-auto">
                <Flame className="w-6 h-6 fill-current" />
              </div>
              <h3 className="text-base font-bold text-white">Nessun Metcon configurato</h3>
              <p className="text-xs text-zinc-400 max-w-xs mx-auto">
                Puoi aggiungere un circuito funzionale ad alta intensità (AMRAP, For Time o EMOM) per completare la seduta.
              </p>
              <button
                type="button"
                onClick={() => setShowMetconModal(true)}
                className="min-h-[44px] py-2.5 px-4 bg-orange-500 hover:bg-orange-400 text-zinc-950 font-black text-xs rounded-xl inline-flex items-center justify-center gap-1.5 shadow-lg shadow-orange-500/20"
              >
                <Plus className="w-4 h-4" />
                Crea o Configura Metcon
              </button>
            </div>
          )}

          {/* Quick jump to pairs or standalone */}
          <div className="flex flex-wrap justify-between items-center gap-2 pt-2">
            {pairGroups.length > 0 ? (
              <button
                type="button"
                onClick={() => setActiveTab(`pair-${pairGroups.length - 1}`)}
                className="min-h-[44px] py-2 px-3 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 rounded-xl text-xs font-bold text-zinc-300 flex items-center gap-1"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Torna alle Super Serie</span>
              </button>
            ) : standaloneItems.length > 0 ? (
              <button
                type="button"
                onClick={() => setActiveTab(`single-${standaloneItems[0].logIndex}`)}
                className="min-h-[44px] py-2 px-3 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 rounded-xl text-xs font-bold text-violet-300 flex items-center gap-1"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Esercizi Singoli</span>
              </button>
            ) : <div />}
            <button
              type="button"
              onClick={() => setActiveTab('cardio')}
              className="min-h-[44px] py-2 px-3 bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-500/40 rounded-xl text-xs font-bold text-cyan-300 flex items-center gap-1"
            >
              <Activity className="w-3.5 h-3.5" />
              <span>Cardio</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* CARDIO SECTION TAB */}
      {activeTab === 'cardio' && (
        <WorkoutCardioSection
          cardioLog={activeSession.cardioLog}
          cardioLiveState={activeSession.cardioLiveState}
          onSaveManualCardio={log => {
            setLastLiveCardioEstimate(null);
            updateActiveSession(prev => ({
              ...prev,
              cardioLog: {
                ...log,
                executionStatus: 'completed'
              },
              cardioLiveState: undefined,
              estimatedCaloriesKcal: undefined,
              calorieSource: undefined
            }));
          }}
          onUpdateCardioLog={updater => {
            const prevCardioSnapshot = activeSession.cardioLog;
            if (prevCardioSnapshot) {
              const previewNext = updater(prevCardioSnapshot);
              if (
                previewNext.caloriesKcal !== prevCardioSnapshot.caloriesKcal ||
                previewNext.durationMin !== prevCardioSnapshot.durationMin ||
                previewNext.executionStatus === 'planned' ||
                previewNext.executionStatus === 'skipped'
              ) {
                setLastLiveCardioEstimate(null);
              }
            }
            updateActiveSession(prev => {
              if (!prev.cardioLog) return prev;
              const prevCardio = prev.cardioLog;
              const next = updater(prevCardio);

              const hasAnyMetrics =
                (next.durationMin || 0) > 0 ||
                (next.caloriesKcal || 0) > 0 ||
                (next.distanceMeters || 0) > 0;

              let nextStatus: ActivityExecutionStatus;
              if (next.executionStatus !== prevCardio.executionStatus && next.executionStatus) {
                nextStatus = next.executionStatus;
              } else if (prevCardio.executionStatus === 'planned') {
                const loggedExecutionMetric =
                  (next.caloriesKcal || 0) > (prevCardio.caloriesKcal || 0) ||
                  (next.distanceMeters || 0) > (prevCardio.distanceMeters || 0);
                nextStatus = loggedExecutionMetric ? 'started' : 'planned';
              } else if (!hasAnyMetrics) {
                nextStatus = 'planned';
              } else if (prevCardio.executionStatus === 'started') {
                nextStatus = 'started';
              } else {
                nextStatus = 'completed';
              }

              const shouldInvalidatePrecomputed =
                next.caloriesKcal !== prevCardio.caloriesKcal ||
                next.durationMin !== prevCardio.durationMin ||
                nextStatus === 'planned' ||
                nextStatus === 'skipped';

              return {
                ...prev,
                cardioLog: {
                  ...next,
                  executionStatus: nextStatus
                },
                ...(shouldInvalidatePrecomputed
                  ? { estimatedCaloriesKcal: undefined, calorieSource: undefined }
                  : {})
              };
            });
          }}
          onRemoveCardio={() => {
            setLastLiveCardioEstimate(null);
            updateActiveSession(prev => ({
              ...prev,
              cardioLog: undefined,
              cardioLiveState: undefined,
              estimatedCaloriesKcal: undefined,
              calorieSource: undefined
            }));
          }}
          onStartLiveCardio={liveState => {
            setLastLiveCardioEstimate(null);
            const nowMs = Date.now();
            updateActiveSession(prev => ({
              ...prev,
              estimatedCaloriesKcal: undefined,
              calorieSource: undefined,
              cardioLiveState: {
                ...liveState,
                startedAtMs: liveState.startedAtMs ?? nowMs,
                activeIntervals:
                  liveState.activeIntervals && liveState.activeIntervals.length > 0
                    ? liveState.activeIntervals
                    : [{ startMs: nowMs }]
              }
            }));
          }}
          onUpdateLiveCardio={updater =>
            updateActiveSession(prev => ({
              ...prev,
              cardioLiveState: prev.cardioLiveState ? updater(prev.cardioLiveState) : undefined
            }))
          }
          onCancelLiveCardio={() => {
            setLastLiveCardioEstimate(null);
            updateActiveSession(prev => ({
              ...prev,
              cardioLiveState: undefined,
              estimatedCaloriesKcal: undefined,
              calorieSource: undefined
            }));
          }}
          onCompleteLiveCardio={() => {
            const currentLive = activeSession.cardioLiveState;
            const nowMs = Date.now();
            if (currentLive && isLiveCardioTargetCompleted(currentLive)) {
              playTimerFinishBeep();
            } else {
              playShortBeep(740, 0.08);
            }
            const live = activeSession.cardioLiveState;
            if (live && live.elapsedSec > 0) {
              const finalLive = finalizeLiveCardioIntervals(live, nowMs);
              const completedTarget = isLiveCardioTargetCompleted(finalLive);
              const mins = Math.max(1, Math.round(finalLive.elapsedSec / 60));
              const liveCardioEstimate = calculateSessionCalories(
                {
                  ...activeSession,
                  routineId: 'cardio_standalone',
                  durationSec: finalLive.elapsedSec,
                  exerciseLogs: [],
                  metconLog: undefined,
                  cardioLog: undefined,
                  cardioLiveState: finalLive
                },
                variants,
                userProfile,
                {
                  isConnected: isHrConnected,
                  isSimulated: isHrSimulated,
                  currentBpm: isHrSimulated ? null : currentBpm,
                  avgBpm: isHrSimulated ? 0 : avgBpm,
                  samples: hrSamples
                }
              );
              setLastLiveCardioEstimate(liveCardioEstimate);
              updateActiveSession(prev => {
                const hasStrengthSetsDone = prev.exerciseLogs.some(l =>
                  l.sets.some(s => s.completed)
                );
                const hasMetconDone = Boolean(
                  prev.metconLog &&
                    prev.metconLog.executionStatus !== 'skipped' &&
                    hasMetconExecutionProgress(prev.metconLog, nowMs)
                );
                const isCardioOnly = !hasStrengthSetsDone && !hasMetconDone;
                return {
                  ...prev,
                  cardioLiveState: undefined,
                  estimatedCaloriesKcal: isCardioOnly ? liveCardioEstimate.totalKcal : undefined,
                  calorieSource: isCardioOnly ? liveCardioEstimate.source : undefined,
                  cardioLog: {
                    equipment: finalLive.equipment,
                    durationMin: mins,
                    caloriesKcal: liveCardioEstimate.totalKcal,
                    distanceMeters:
                      finalLive.distanceMeters && finalLive.distanceMeters > 0
                        ? finalLive.distanceMeters
                        : undefined,
                    sensations:
                      finalLive.mode === 'intervals' && finalLive.intervals
                        ? completedTarget
                          ? `Rilevazione live intervalli completata (${finalLive.currentRound || 1}/${finalLive.intervals.rounds} giri)`
                          : `Rilevazione live intervalli parziale (${finalLive.currentRound || 1}/${finalLive.intervals.rounds} giri)`
                        : completedTarget
                        ? `Rilevazione cardio live completata (${formatSecs(finalLive.elapsedSec)})`
                        : `Rilevazione cardio live parziale (${formatSecs(finalLive.elapsedSec)})`,
                    mode: finalLive.mode,
                    intervalsCompleted:
                      finalLive.mode === 'intervals' ? finalLive.currentRound : undefined,
                    totalIntervals:
                      finalLive.mode === 'intervals' ? finalLive.intervals?.rounds : undefined,
                    executionStatus: completedTarget ? 'completed' : 'started'
                  }
                };
              });
            } else {
              setLastLiveCardioEstimate(null);
              updateActiveSession(prev => ({
                ...prev,
                cardioLiveState: undefined,
                estimatedCaloriesKcal: undefined,
                calorieSource: undefined
              }));
            }
          }}
          onOpenHeartRateModal={() => setShowHeartRateModal(true)}
        />
      )}

      {/* Direct Always-Visible Thumb-Zone Quick Add Actions (hidden on empty starter card where options already sit center-stage) */}
      {!isShowingEmptyBuilder && (
        <div className={`mt-3 w-full ${isCustomEmptySession ? 'grid grid-cols-2 gap-2' : ''}`}>
          <button
            type="button"
            onClick={openAddStandaloneModal}
            className="w-full min-h-[44px] py-2.5 px-3 bg-violet-500/15 hover:bg-violet-500/25 active:scale-[0.99] border border-violet-500/40 rounded-2xl text-xs font-bold text-violet-200 flex items-center justify-center gap-1.5 transition-all"
          >
            <Plus className="w-4 h-4 text-violet-400 stroke-[3] shrink-0" />
            <span className="truncate">{isCustomEmptySession ? 'Singolo' : 'Aggiungi Esercizio Singolo'}</span>
          </button>

          {isCustomEmptySession && (
            <button
              type="button"
              onClick={openAddPairModal}
              className="w-full min-h-[44px] py-2.5 px-3 bg-emerald-500/15 hover:bg-emerald-500/25 active:scale-[0.99] border border-emerald-500/40 rounded-2xl text-xs font-bold text-emerald-300 flex items-center justify-center gap-1.5 transition-all"
            >
              <Plus className="w-4 h-4 text-emerald-400 stroke-[3] shrink-0" />
              <span className="truncate">Super Serie</span>
            </button>
          )}
        </div>
      )}

      {/* Collapsible Secondary Drawer: Note Seduta & Azioni Extra */}
      <div className="mt-2.5 w-full">
        <button
          type="button"
          onClick={() => setShowSecondaryDetails(v => !v)}
          className="w-full py-2 px-3 bg-zinc-900/70 hover:bg-zinc-900 border border-zinc-800 rounded-2xl text-[11px] font-bold text-zinc-400 hover:text-zinc-200 flex items-center justify-between transition-colors"
        >
          <span>Note seduta e opzioni</span>
          <span>{showSecondaryDetails ? '▲ Nascondi' : '▼ Mostra'}</span>
        </button>

        {showSecondaryDetails && (
          <div className="mt-2 space-y-2.5 animate-in fade-in duration-150">
            <div className="bg-zinc-900/80 border border-zinc-800/80 rounded-2xl p-2.5 w-full">
              <label className="block text-xs font-semibold text-zinc-400 mb-1">
                Note della seduta (opzionale)
              </label>
              <textarea
                rows={2}
                placeholder="Fatica, RPE, sensazioni muscolari..."
                value={activeSession.generalNotes || ''}
                onChange={e =>
                  updateActiveSession(prev => ({
                    ...prev,
                    generalNotes: e.target.value
                  }))
                }
                className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-1.5 text-xs text-white focus:outline-none focus:border-emerald-500 resize-none"
              />
            </div>

            <div className="p-3 bg-zinc-900 border border-zinc-800 rounded-2xl flex flex-col gap-2 w-full">
              <div className="flex items-center gap-2 w-full">
                <button
                  type="button"
                  onClick={openAddStandaloneModal}
                  className="flex-1 py-2.5 px-3 bg-violet-500/15 hover:bg-violet-500/25 text-violet-300 border border-violet-500/40 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Plus className="w-4 h-4 text-violet-400 stroke-[2.5]" />
                  <span>Esercizio Singolo</span>
                </button>

                <button
                  type="button"
                  onClick={() => startRestTimer(90, 'Recupero')}
                  className="py-2.5 px-3 bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-700/80 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 shrink-0 transition-colors"
                >
                  <Timer className="w-4 h-4 text-emerald-400" />
                  <span>Recupero 90s</span>
                </button>
              </div>

              <button
                type="button"
                onClick={openFinishConfirmation}
                className="w-full py-3 bg-emerald-500 hover:bg-emerald-400 active:scale-[0.99] text-zinc-950 font-black text-xs tracking-wide rounded-xl shadow-lg shadow-emerald-500/20 flex items-center justify-center gap-1.5 transition-all"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>Termina e Salva Seduta</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Shared Exercise Picker & Form Modals (Swap, Add Standalone, or Build Super Set) */}
      <ExercisePickerModal
        isOpen={selectedVariantModal.isOpen}
        onClose={() => {
          setShowCreateCustomModal(false);
          setSelectedVariantModal({
            isOpen: false,
            exerciseIndex: -1,
            currentVariantId: '',
            pattern: '',
            mode: 'swap'
          });
        }}
        mode={
          selectedVariantModal.mode === 'add_standalone'
            ? 'add_standalone'
            : selectedVariantModal.mode === 'swap'
            ? 'swap'
            : 'pick'
        }
        variants={variants}
        variantWeights={variantWeights}
        userProfile={userProfile}
        prsResetAt={prsResetAt}
        currentVariantId={selectedVariantModal.currentVariantId}
        pattern={selectedVariantModal.pattern}
        showMasterToggle={!isCustomEmptySession && selectedVariantModal.mode === 'swap'}
        subtitle={
          selectedVariantModal.mode === 'add_pair_1'
            ? 'Nuova Super Serie · Passo 1 di 2'
            : selectedVariantModal.mode === 'add_pair_2'
            ? 'Nuova Super Serie · Passo 2 di 2'
            : undefined
        }
        title={
          selectedVariantModal.mode === 'add_pair_1'
            ? '1° Esercizio della Coppia'
            : selectedVariantModal.mode === 'add_pair_2'
            ? `2° Abbinato a ${
                selectedVariantModal.pendingPrimaryVariant?.name ||
                variants.find(v => v.id === selectedVariantModal.pendingPrimaryId)?.name ||
                '1° Esercizio'
              }`
            : undefined
        }
        createButtonLabel="Nuovo"
        onRequestCreateCustom={query => {
          setCreateCustomPrefill(query);
          setShowCreateCustomModal(true);
        }}
        onSelect={(variantId, options) =>
          handleSelectVariantFromModal(
            variantId,
            options?.applyToMaster,
            options?.initialSetsPreset
          )
        }
      />

      <ExerciseFormModal
        isOpen={selectedVariantModal.isOpen && showCreateCustomModal}
        mode="create"
        prefillName={createCustomPrefill}
        defaultPattern={selectedVariantModal.pattern || 'custom'}
        existingNames={variants.map(v => v.name)}
        submitLabel={
          selectedVariantModal.mode === 'add_standalone' ? 'Crea e Aggiungi' : 'Salva e Applica'
        }
        onClose={() => setShowCreateCustomModal(false)}
        onSubmit={(payload: ExerciseFormPayload) => {
          const created = addVariant(payload);
          showToast({ tone: 'success', message: 'Esercizio personalizzato salvato' });
          setShowCreateCustomModal(false);
          setCreateCustomPrefill('');
          handleSelectVariantFromModal(
            created.id,
            selectedVariantModal.mode === 'swap',
            undefined,
            created
          );
        }}
      />

      {/* Unified Metcon Workspace Modal (executed) */}
      <MetconWorkspaceModal
        isOpen={showMetconModal}
        onClose={() => setShowMetconModal(false)}
        contextMode="executed"
        session={activeSession}
        existingMetcon={activeSession.metconLog ?? null}
        existingMetconId={activeSession.id}
        initialTab={activeSession.metconLog ? 'edit' : 'generate'}
        onUpdateActiveSessionMetcon={handleApplyCustomMetcon}
      />

      {/* Finish Confirmation Modal */}
      <ConfirmDialog
        isOpen={showFinishConfirm}
        variant="primary"
        icon={<CheckCircle2 className="w-6 h-6" />}
        title="Ottimo lavoro!"
        description={
          isPureMetconSession && metconPresentation ? (
            <span className="block space-y-1">
              <span className="block text-zinc-200 font-medium">
                {metconPresentation.protocolLabel}
                {metconPresentation.statusLabel ? (
                  <>
                    {' · '}
                    <span className={metconStatusToneClasses[metconPresentation.statusTone]}>
                      {metconPresentation.statusLabel}
                    </span>
                  </>
                ) : null}
              </span>
              {!metconPresentation.willBeArchived ? (
                <span className="block text-amber-400">
                  {metconPresentation.statusKind === 'skipped'
                    ? 'Metcon saltato: non verrà archiviato nello storico.'
                    : 'Metcon non avviato: non verrà archiviato nello storico.'}
                </span>
              ) : (
                <span className="block text-zinc-300 tabular-nums">
                  {[
                    metconPresentation.formattedForTimeScore !== null
                      ? `Score ${metconPresentation.formattedForTimeScore}`
                      : null,
                    metconPresentation.roundsText !== null
                      ? `${metconPresentation.roundsLabel}: ${metconPresentation.roundsText}`
                      : null,
                    metconPresentation.formattedElapsed !== null
                      ? `Tempo Metcon: ${metconPresentation.formattedElapsed}`
                      : null,
                    metconPresentation.formattedTimeCap !== null
                      ? `Time Cap: ${metconPresentation.formattedTimeCap}`
                      : null
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              )}
              <span className="block text-zinc-400 tabular-nums">
                Durata seduta: {formatSecs(workoutDurationSec)}
                {' · '}
                <span className="text-amber-400 font-semibold">
                  ~{calorieEstimate.totalKcal} kcal stimate
                </span>
              </span>
            </span>
          ) : (
            <span className="block space-y-1.5">
              <span className="block">
                Completate {completedSets} serie su {totalSets} in {formatSecs(workoutDurationSec)}.{' '}
                <span className="text-emerald-400 font-semibold">
                  Riposo effettivo: {formatSecs(totalActualRestSec)}
                </span>
                {' · '}
                <span className="text-amber-400 font-semibold">
                  ~{calorieEstimate.totalKcal} kcal stimate
                </span>
              </span>
              {metconPresentation && (
                <span className="block text-xs text-zinc-300 tabular-nums">
                  <span className="text-amber-400 font-semibold">
                    Metcon ({metconPresentation.protocolLabel})
                  </span>
                  {metconPresentation.statusLabel ? (
                    <>
                      {' · '}
                      <span className={metconStatusToneClasses[metconPresentation.statusTone]}>
                        {metconPresentation.statusLabel}
                      </span>
                    </>
                  ) : null}
                  {!metconPresentation.willBeArchived ? (
                    <span className="text-amber-400">
                      {metconPresentation.statusKind === 'skipped'
                        ? ' — saltato, non verrà archiviato.'
                        : ' — non avviato, non verrà archiviato.'}
                    </span>
                  ) : (
                    <>
                      {metconPresentation.formattedForTimeScore !== null
                        ? ` · Score ${metconPresentation.formattedForTimeScore}`
                        : null}
                      {metconPresentation.roundsText !== null
                        ? ` · ${metconPresentation.roundsLabel}: ${metconPresentation.roundsText}`
                        : null}
                      {metconPresentation.formattedElapsed !== null
                        ? ` · Tempo Metcon: ${metconPresentation.formattedElapsed}`
                        : null}
                    </>
                  )}
                </span>
              )}
            </span>
          )
        }
        cancelLabel="Continua"
        confirmLabel="Conferma e Salva"
        onCancel={() => setShowFinishConfirm(false)}
        onConfirm={() => {
          const nowMs = Date.now();
          const finalTitle = (saveRoutineTitle || activeSession.routineTitle || 'Scheda Personalizzata').trim();
          const live = activeSession.cardioLiveState;
          const finalLive = live && live.elapsedSec > 0
            ? finalizeLiveCardioIntervals(live, nowMs)
            : undefined;
          const liveCardioEstimate = finalLive
            ? calculateSessionCalories(
                {
                  ...activeSession,
                  routineId: 'cardio_standalone',
                  durationSec: finalLive.elapsedSec,
                  exerciseLogs: [],
                  metconLog: undefined,
                  cardioLog: undefined,
                  cardioLiveState: finalLive
                },
                variants,
                userProfile,
                {
                  isConnected: isHrConnected,
                  isSimulated: isHrSimulated,
                  currentBpm: isHrSimulated ? null : currentBpm,
                  avgBpm: isHrSimulated ? 0 : avgBpm,
                  samples: hrSamples
                }
              )
            : undefined;

          const finalizedCardioLog =
            finalLive && liveCardioEstimate
              ? {
                  equipment: finalLive.equipment,
                  durationMin: Math.max(1, Math.round(finalLive.elapsedSec / 60)),
                  caloriesKcal: liveCardioEstimate.totalKcal,
                  distanceMeters:
                    finalLive.distanceMeters && finalLive.distanceMeters > 0
                      ? finalLive.distanceMeters
                      : undefined,
                  sensations: isLiveCardioTargetCompleted(finalLive)
                    ? `Rilevazione cardio live completata (${formatSecs(finalLive.elapsedSec)})`
                    : `Rilevazione cardio live parziale (${formatSecs(finalLive.elapsedSec)})`,
                  mode: finalLive.mode,
                  intervalsCompleted:
                    finalLive.mode === 'intervals' ? finalLive.currentRound : undefined,
                  totalIntervals:
                    finalLive.mode === 'intervals' ? finalLive.intervals?.rounds : undefined,
                  executionStatus: isLiveCardioTargetCompleted(finalLive)
                    ? ('completed' as const)
                    : ('started' as const)
                }
              : activeSession.cardioLog;

          const sessionForSave = finalizedCardioLog
            ? { ...activeSession, cardioLog: finalizedCardioLog, cardioLiveState: undefined }
            : activeSession;

          if (isCustomEmptySession && saveAlsoAsRoutine && !isSessionEmpty) {
            try {
              saveSessionAsRoutine(sessionForSave, {
                title: finalTitle,
                dayKey: saveRoutineDayKey
              });
            } catch (err) {
              const message =
                err instanceof Error && err.message.trim().length > 0
                  ? err.message
                  : 'La sessione può rimanere nello storico, ma non può essere trasformata in una routine riutilizzabile finché la durata prescritta non è deterministica.';
              showToast({
                tone: 'warning',
                title: 'Scheda non salvata',
                message
              });
            }
          }

          const hasExecutedMetcon = Boolean(
            activeSession.metconLog &&
              activeSession.metconLog.executionStatus !== 'skipped' &&
              hasMetconExecutionProgress(activeSession.metconLog, nowMs)
          );
          const isCardioOnlyExecuted =
            completedSets === 0 &&
            !hasExecutedMetcon &&
            Boolean(
              finalizedCardioLog &&
                finalizedCardioLog.executionStatus !== 'planned' &&
                finalizedCardioLog.executionStatus !== 'skipped'
            );

          const precomputedCardioOnlyEstimate =
            !activeSession.cardioLiveState &&
            activeSession.cardioLog &&
            activeSession.cardioLog.executionStatus !== 'planned' &&
            activeSession.cardioLog.executionStatus !== 'skipped' &&
            (activeSession.cardioLog.caloriesKcal ?? 0) > 0 &&
            activeSession.estimatedCaloriesKcal === activeSession.cardioLog.caloriesKcal &&
            activeSession.calorieSource
              ? {
                  totalKcal: activeSession.estimatedCaloriesKcal,
                  source: activeSession.calorieSource
                }
              : null;

          const effectiveCardioEstimate =
            liveCardioEstimate ||
            (!activeSession.cardioLiveState
              ? lastLiveCardioEstimate || precomputedCardioOnlyEstimate
              : null);
          finishWorkout(getHrSessionData(), {
            ...(isCustomEmptySession && finalTitle !== activeSession.routineTitle
              ? { routineTitle: finalTitle }
              : {}),
            ...(finalizedCardioLog
              ? { cardioLog: finalizedCardioLog, cardioLiveState: undefined }
              : {}),
            ...(isCardioOnlyExecuted && effectiveCardioEstimate
              ? {
                  estimatedCaloriesKcal: effectiveCardioEstimate.totalKcal,
                  calorieSource: effectiveCardioEstimate.source
                }
              : {})
          });
          setLastLiveCardioEstimate(null);
          resetHrSessionData();
          setShowFinishConfirm(false);
        }}
      >
        <div className="space-y-3">
          <div className="text-center">
            <button
              type="button"
              onClick={() => setShowBiometricsModal(true)}
              className="min-h-[44px] inline-flex items-center px-2 text-[11px] text-zinc-400 hover:text-white underline underline-offset-2 transition-colors"
            >
              {calorieEstimate.source === 'heart_rate' || calorieEstimate.source === 'hybrid'
                ? `Dettaglio kcal (FC ${calorieEstimate.avgBpmUsed || '--'} BPM · ${userProfile.weightKg}kg)`
                : `Dettaglio kcal (${userProfile.weightKg}kg · ${userProfile.heightCm}cm)`}
            </button>
          </div>

          {isCustomEmptySession && !isSessionEmpty && (
            <div className="text-left bg-zinc-950/75 border border-zinc-800 rounded-2xl p-3 space-y-2.5">
              <label className="flex items-center gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={saveAlsoAsRoutine}
                  onChange={e => setSaveAlsoAsRoutine(e.target.checked)}
                  className="w-4 h-4 rounded text-emerald-500 focus:ring-emerald-400 bg-zinc-800 border-zinc-700"
                />
                <span className="text-xs font-semibold text-zinc-200">
                  Salva anche tra le Schede per i prossimi allenamenti
                </span>
              </label>

              {saveAlsoAsRoutine && (
                <div className="space-y-2 pt-1">
                  <input
                    type="text"
                    value={saveRoutineTitle}
                    placeholder="Titolo nuova scheda..."
                    onFocus={e => e.currentTarget.select()}
                    onChange={e => setSaveRoutineTitle(e.target.value)}
                    className="w-full min-h-[44px] bg-zinc-900 border border-zinc-700 rounded-xl px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-emerald-500"
                  />
                  <div className="grid grid-cols-7 gap-1">
                    {FINISH_WEEKDAYS.map(d => (
                      <button
                        key={d.key}
                        type="button"
                        onClick={() => setSaveRoutineDayKey(d.key)}
                        className={`min-h-[36px] py-1 rounded-lg text-[10px] font-bold border transition-colors ${
                          saveRoutineDayKey === d.key
                            ? 'bg-emerald-500 text-zinc-950 border-emerald-400'
                            : 'bg-zinc-900 text-zinc-400 border-zinc-800 hover:text-zinc-200'
                        }`}
                      >
                        {d.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </ConfirmDialog>

      {/* Discard Confirmation Modal */}
      <ConfirmDialog
        isOpen={showDiscardConfirm}
        variant="danger"
        icon={<RotateCcw className="w-5 h-5" />}
        title="Abbandonare l'allenamento?"
        description="I dati registrati in questa sessione andranno persi. Sei sicuro?"
        cancelLabel="Annulla"
        confirmLabel="Abbandona"
        onCancel={() => setShowDiscardConfirm(false)}
        onConfirm={() => {
          discardActiveWorkout();
          resetHrSessionData();
          setShowDiscardConfirm(false);
        }}
      />



      {/* Warmup Modal */}
      {showWarmupModal && (
        <WarmupModal
          isOpen={true}
          onClose={() => setShowWarmupModal(false)}
          dayKey={(activeSession.dayKey as any) || 'lun'}
          defaultTargetWeightKg={activeSession.exerciseLogs[0]?.sets[0]?.targetWeight || activeSession.exerciseLogs[0]?.sets[0]?.actualWeight || 80}
        />
      )}

      {/* Heart Rate Monitor Modal (BLE Connection & Live Telemetry) */}
      <HeartRateModal
        isOpen={showHeartRateModal}
        onClose={() => setShowHeartRateModal(false)}
      />

      {/* User Biometrics & Live Calorie Breakdown Modal */}
      <UserBiometricsModal
        isOpen={showBiometricsModal}
        onClose={() => setShowBiometricsModal(false)}
        calorieEstimate={calorieEstimate}
        onOpenHeartRateModal={() => setShowHeartRateModal(true)}
      />
    </div>
  );
};
