import React, { useState, useEffect } from 'react';
import { useWorkout } from '../context/WorkoutContext';
import { useHeartRate } from '../context/HeartRateContext';
import { VariantSelectorModal, StandaloneSetsPreset } from './VariantSelectorModal';
import { MetconCustomizerModal } from './MetconCustomizerModal';
import { MetconSection } from './MetconSection';
import { WarmupModal } from './WarmupModal';
import { HeartRateModal } from './HeartRateModal';
import { evaluateProgression } from '../utils/progression';
import { MetconResultLog } from '../types/workout';
import { MUSCLE_GROUPS } from '../utils/muscleGroups';
import { EditableNumberInput } from './EditableNumberInput';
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
  Trophy
} from 'lucide-react';
import { playShortBeep, playTimerFinishBeep } from '../utils/audio';

export const ActiveWorkoutView: React.FC = () => {
  const {
    activeSession,
    updateActiveSession,
    finishWorkout,
    discardActiveWorkout,
    variants,
    variantWeights,
    startRestTimer,
    swapExerciseInRoutine,
    restTimer,
    getLastRecordedWeightForVariant,
    recordExerciseSetWeight
  } = useWorkout();

  // All Hooks MUST be at the top of the component unconditionally
  const [showWarmupModal, setShowWarmupModal] = useState(false);
  const [directWeightModal, setDirectWeightModal] = useState<{
    exerciseIdx: number;
    setIdx: number;
    currentWeight: number;
    exerciseName: string;
    isStandalone?: boolean;
  } | null>(null);
  const [directWeightValue, setDirectWeightValue] = useState<number>(0);
  const [propagateToAllSets, setPropagateToAllSets] = useState<boolean>(true);

  const [directRepsModal, setDirectRepsModal] = useState<{
    exerciseIdx: number;
    setIdx: number;
    currentReps: number;
    exerciseName: string;
  } | null>(null);
  const [directRepsValue, setDirectRepsValue] = useState<number>(0);
  const [propagateRepsToAllSets, setPropagateRepsToAllSets] = useState<boolean>(false);

  const [selectedVariantModal, setSelectedVariantModal] = useState<{
    isOpen: boolean;
    exerciseIndex: number;
    currentVariantId: string;
    pattern: string;
    mode: 'swap' | 'add_standalone';
  }>({
    isOpen: false,
    exerciseIndex: -1,
    currentVariantId: '',
    pattern: '',
    mode: 'swap'
  });

  const [confirmRemoveStandaloneIdx, setConfirmRemoveStandaloneIdx] = useState<number | null>(null);
  const [showMetconModal, setShowMetconModal] = useState(false);
  const [showFinishConfirm, setShowFinishConfirm] = useState(false);
  const [showDiscardConfirm, setShowDiscardConfirm] = useState(false);
  const [showHeartRateModal, setShowHeartRateModal] = useState(false);

  // Heart Rate telemetry
  const {
    isConnected: isHrConnected,
    currentBpm,
    deviceName: hrDeviceName,
    getSessionData: getHrSessionData,
    resetSessionData: resetHrSessionData
  } = useHeartRate();

  // Active workout duration ticker
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Navigation and round mode states
  const [activeTab, setActiveTab] = useState<string>(() => {
    if (!activeSession) return 'pair-0';
    const firstPairedIdx = activeSession.exerciseLogs.findIndex(e => !e.isStandalone);
    if (firstPairedIdx !== -1) return 'pair-0';
    const firstStandaloneIdx = activeSession.exerciseLogs.findIndex(e => e.isStandalone);
    if (firstStandaloneIdx !== -1) return `single-${firstStandaloneIdx}`;
    if (activeSession.metconLog) return 'metcon';
    if (activeSession.cardioLog) return 'cardio';
    return 'pair-0';
  });
  const [pairActiveRound, setPairActiveRound] = useState<Record<number, number>>({});
  const [standaloneActiveSet, setStandaloneActiveSet] = useState<Record<number, number>>({});
  const [viewMode, setViewMode] = useState<'focus' | 'matrix'>('focus');
  const [showSecondaryDetails, setShowSecondaryDetails] = useState(false);

  // Early return if no session
  if (!activeSession) return null;

  const workoutDurationSec = Math.max(0, Math.floor((now - activeSession.startTime) / 1000));
  const formatSecs = (totalSec: number) => {
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
  };

  const currentRestRunningSec = restTimer.isRunning
    ? Math.max(0, restTimer.totalSeconds - restTimer.secondsRemaining)
    : 0;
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
    const targetLog = activeSession.exerciseLogs[exerciseIdx];
    if (!targetLog) return;
    const oldWeight = targetLog.sets[setIdx]?.actualWeight || 0;
    const newWeight = Math.max(0, Math.round((oldWeight + delta) * 10) / 10);
    const reps = targetLog.sets[setIdx]?.actualReps || 0;

    updateActiveSession(prev => {
      const logs = [...prev.exerciseLogs];
      const tLog = { ...logs[exerciseIdx] };
      const updatedSets = tLog.sets.map((s, idx) => {
        if (idx === setIdx) return { ...s, actualWeight: newWeight };
        if (setIdx === 0 && !s.completed && s.actualWeight === oldWeight) {
          return { ...s, actualWeight: newWeight };
        }
        return s;
      });
      tLog.sets = updatedSets;
      logs[exerciseIdx] = tLog;
      return { ...prev, exerciseLogs: logs };
    });

    recordExerciseSetWeight(targetLog.variantId, newWeight, reps);
  };

  const handleConfirmDirectWeight = (exerciseIdx: number, setIdx: number, newWeight: number, applyAll: boolean) => {
    const targetLog = activeSession.exerciseLogs[exerciseIdx];
    if (!targetLog) return;
    const reps = targetLog.sets[setIdx]?.actualReps || 0;

    updateActiveSession(prev => {
      const logs = [...prev.exerciseLogs];
      const tLog = { ...logs[exerciseIdx] };
      const sets = tLog.sets.map((s, idx) => {
        if (idx === setIdx || (applyAll && !s.completed)) {
          return { ...s, actualWeight: newWeight };
        }
        return s;
      });
      tLog.sets = sets;
      logs[exerciseIdx] = tLog;
      return { ...prev, exerciseLogs: logs };
    });

    recordExerciseSetWeight(targetLog.variantId, newWeight, reps);
  };

  const handleRepsChange = (exerciseIdx: number, setIdx: number, delta: number) => {
    playShortBeep(700, 0.04);
    updateActiveSession(prev => {
      const logs = [...prev.exerciseLogs];
      const tLog = { ...logs[exerciseIdx] };
      const sets = [...tLog.sets];
      const newReps = Math.max(0, sets[setIdx].actualReps + delta);
      sets[setIdx] = { ...sets[setIdx], actualReps: newReps };
      tLog.sets = sets;
      logs[exerciseIdx] = tLog;
      return { ...prev, exerciseLogs: logs };
    });
  };

  const handleConfirmDirectReps = (exerciseIdx: number, setIdx: number, newReps: number, applyAll: boolean) => {
    const cleanReps = Math.max(0, Math.round(newReps));
    updateActiveSession(prev => {
      const logs = [...prev.exerciseLogs];
      const tLog = { ...logs[exerciseIdx] };
      tLog.sets = tLog.sets.map((s, idx) => {
        if (idx === setIdx || (applyAll && !s.completed)) {
          return { ...s, actualReps: cleanReps, targetReps: s.completed ? s.targetReps : cleanReps };
        }
        return s;
      });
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
      const pText = `${pL.variantName} (${pN?.actualWeight ?? 0}kg × ${pN?.actualReps ?? 0}r)`;
      const sText = sL && sN ? ` + ${sL.variantName} (${sN.actualWeight}kg × ${sN.actualReps}r)` : '';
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
    const weightToRecord = targetSet.actualWeight || 0;
    const repsToRecord = targetSet.actualReps || 0;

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
      if (weightToRecord > 0) {
        recordExerciseSetWeight(targetLog.variantId, weightToRecord, repsToRecord);
      }
      const currentStandalonePos = standaloneItems.findIndex(i => i.logIndex === exerciseIdx);
      const nextStandaloneItem =
        currentStandalonePos !== -1 && currentStandalonePos + 1 < standaloneItems.length
          ? standaloneItems[currentStandalonePos + 1]
          : null;

      const nextSet = targetLog.sets[setIdx + 1];
      const nextUp = nextSet
        ? `Serie ${setIdx + 2} • ${targetLog.variantName} (${nextSet.actualWeight}kg × ${nextSet.actualReps}r)`
        : nextStandaloneItem
        ? `Prossimo Esercizio • ${nextStandaloneItem.log.variantName}`
        : `Aggiungi Serie ${targetLog.sets.length + 1} o passa al blocco successivo`;

      if (setIdx + 1 < targetLog.sets.length) {
        setStandaloneActiveSet(curr => ({ ...curr, [exerciseIdx]: setIdx + 1 }));
      } else if (nextStandaloneItem) {
        setActiveTab(`single-${nextStandaloneItem.logIndex}`);
      }

      const restTime = targetLog.isFondamentale ? 120 : 90;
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
      const newSet = {
        setNumber: nextSetNum,
        targetWeight: prevSet ? prevSet.actualWeight : 0,
        actualWeight: prevSet ? prevSet.actualWeight : 0,
        targetReps: prevSet ? prevSet.actualReps : 10,
        actualReps: prevSet ? prevSet.actualReps : 10,
        completed: false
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
      nextTab = activeSession.metconLog ? 'metcon' : 'cardio';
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

  const handleCompleteCurrentRound = (pairIdx: number, roundIdx: number) => {
    const pg = pairGroups[pairIdx];
    if (!pg) return;
    const currentLogs = activeSession.exerciseLogs;
    const pLog = currentLogs[pg.primaryLogIndex];
    const sLog = pg.secondaryLogIndex !== undefined ? currentLogs[pg.secondaryLogIndex] : null;
    if (!pLog) return;

    const pSet = pLog.sets[roundIdx];
    const sSet = sLog?.sets[roundIdx];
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

    if (pSet && pSet.actualWeight > 0) {
      recordExerciseSetWeight(pLog.variantId, pSet.actualWeight, pSet.actualReps);
    }
    if (sLog && sSet && sSet.actualWeight > 0) {
      recordExerciseSetWeight(sLog.variantId, sSet.actualWeight, sSet.actualReps);
    }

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
    const weightToRecord = targetSet.actualWeight || 0;
    const repsToRecord = targetSet.actualReps || 0;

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
      if (weightToRecord > 0) {
        recordExerciseSetWeight(targetLog.variantId, weightToRecord, repsToRecord);
      }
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
    initialSetsPreset?: StandaloneSetsPreset
  ) => {
    const newVariant = variants.find(v => v.id === newVariantId);
    if (!newVariant) return;

    const defaultWeight = getLastRecordedWeightForVariant(newVariant.id, newVariant.name);

    // Mode 1: Adding a new standalone single exercise outside super sets
    if (selectedVariantModal.mode === 'add_standalone') {
      const newLogIndex = activeSession.exerciseLogs.length;
      const fallbackReps =
        newVariant.category === 'fondamentale'
          ? 5
          : newVariant.category === 'core'
          ? 15
          : 10;
      const setCount = Math.max(1, initialSetsPreset?.sets || 1);
      const repsPerSet = initialSetsPreset?.reps || fallbackReps;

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

    // Mode 2: Swapping an existing exercise
    const { exerciseIndex } = selectedVariantModal;
    if (exerciseIndex < 0) return;
    const oldLog = activeSession.exerciseLogs[exerciseIndex];

    updateActiveSession(prev => {
      const logs = [...prev.exerciseLogs];
      const existing = logs[exerciseIndex];
      if (!existing) return prev;
      const updatedSets = existing.sets.map(s => ({
        ...s,
        targetWeight: defaultWeight,
        actualWeight: defaultWeight
      }));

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
    updateActiveSession(prev => ({
      ...prev,
      metconLog: newMetcon
    }));
  };

  const totalSets = activeSession.exerciseLogs.reduce((acc, log) => acc + log.sets.length, 0);
  const completedSets = activeSession.exerciseLogs.reduce(
    (acc, log) => acc + log.sets.filter(s => s.completed).length,
    0
  );
  const workoutProgressPercent = totalSets > 0 ? Math.round((completedSets / totalSets) * 100) : 0;

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 pb-28 pt-2 px-2 sm:px-4 max-w-lg mx-auto w-full box-border">
      {/* Ultra-Compact Sticky Session Bar (leaves maximum screen space for the active round) */}
      <header className="sticky top-1 z-20 bg-zinc-900/95 backdrop-blur-md border border-zinc-800 rounded-2xl p-2 mb-2 shadow-xl w-full">
        {/* Row 1: Live Timer + Routine Title + Quick Session Actions */}
        <div className="flex items-center justify-between gap-1.5 mb-1.5 w-full">
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0" />
            <span className="text-xs font-mono font-black text-emerald-400 shrink-0 tabular-nums">
              {formatSecs(workoutDurationSec)}
            </span>
            <span className="text-zinc-600 text-[10px] shrink-0">•</span>
            <h1 className="text-xs font-bold text-white truncate min-w-0">
              {activeSession.routineTitle}
            </h1>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {/* Compact HR Live Pill */}
            <button
              type="button"
              onClick={() => setShowHeartRateModal(true)}
              className={`px-1.5 py-1 rounded-lg border text-[10px] font-bold flex items-center gap-1 transition-all shrink-0 ${
                isHrConnected
                  ? 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                  : 'bg-zinc-800/80 hover:bg-zinc-800 border-zinc-700/60 text-zinc-400 hover:text-rose-400'
              }`}
              title={
                isHrConnected
                  ? `Fascia collegata: ${hrDeviceName || 'BLE'} (${currentBpm || '--'} BPM)`
                  : 'Connetti Fascia Cardio BLE'
              }
            >
              <Heart
                className={`w-3 h-3 ${
                  isHrConnected && currentBpm ? 'fill-rose-500 text-rose-500 animate-pulse' : ''
                }`}
              />
              {isHrConnected ? (
                <span className="font-mono font-black text-white">{currentBpm ?? '--'}</span>
              ) : (
                <span>FC</span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setShowWarmupModal(true)}
              className="p-1.5 bg-orange-500/15 hover:bg-orange-500/25 border border-orange-500/30 rounded-lg text-orange-400 transition-colors shrink-0"
              title="Riscaldamento"
            >
              <Flame className="w-3.5 h-3.5 fill-current" />
            </button>

            <button
              type="button"
              onClick={() => setShowFinishConfirm(true)}
              className="px-2 py-1 bg-emerald-500 hover:bg-emerald-400 active:scale-95 text-zinc-950 font-black text-[10px] rounded-lg flex items-center gap-1 shadow-sm transition-all shrink-0"
              title="Termina e salva allenamento"
            >
              <CheckCircle2 className="w-3 h-3 stroke-[2.5]" />
              <span>Termina</span>
            </button>

            <button
              type="button"
              onClick={() => setShowDiscardConfirm(true)}
              className="p-1 text-zinc-500 hover:text-red-400 rounded-lg hover:bg-zinc-800 transition-colors shrink-0"
              title="Abbandona allenamento"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Row 2: Slim Progress Bar + Compact Counters */}
        <div className="flex items-center gap-2">
          <div className="flex-1 bg-zinc-800 rounded-full h-1.5 overflow-hidden">
            <div
              className="bg-emerald-500 h-full transition-all duration-300 rounded-full"
              style={{ width: `${workoutProgressPercent}%` }}
            />
          </div>
          <span className="text-[10px] font-mono font-bold text-zinc-300 shrink-0 tabular-nums">
            {completedSets}/{totalSets} • Rip. {formatSecs(totalActualRestSec)}
          </span>
        </div>

        {activeSession.fatigueAdjustmentsApplied && (
          <div className="mt-1.5 p-1 px-2 bg-amber-500/10 border border-amber-500/30 rounded-lg text-[10px] text-amber-300 flex items-center gap-1.5">
            <AlertTriangle className="w-3 h-3 text-amber-400 shrink-0" />
            <span className="truncate">Adattamento Pallavolo attivo (-20-25%).</span>
          </div>
        )}
      </header>

      {/* Primary Section Segmented Bar (Mobile Tabs: Coppia A, B, C, Metcon, Cardio) */}
      <nav aria-label="Sezioni Allenamento" className="mb-2.5 w-full">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none w-full">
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
                className={`py-1.5 px-2 rounded-xl text-center border transition-all flex flex-col items-center justify-center shrink-0 min-w-[70px] ${
                  isPairActive
                    ? 'bg-emerald-500/20 border-emerald-500 text-white shadow-md shadow-emerald-500/10'
                    : isPairFinished
                    ? 'bg-zinc-900 border-emerald-500/40 text-emerald-400'
                    : 'bg-zinc-900/80 border-zinc-800 text-zinc-400 hover:border-zinc-700'
                }`}
              >
                <div className="flex items-center gap-1">
                  <span className="text-[11px] font-black">Coppia {pg.pairCode}</span>
                  {isPairFinished && <Check className="w-3 h-3 text-emerald-400 stroke-[3]" />}
                </div>
                <span className={`text-[9px] font-mono font-medium ${isPairFinished ? 'text-emerald-400' : 'text-zinc-500'}`}>
                  {donePairSets}/{totalPairSets}
                </span>
              </button>
            );
          })}

          {/* Standalone Single Exercise Tabs */}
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
                className={`py-1.5 px-2.5 rounded-xl text-center border transition-all flex flex-col items-center justify-center shrink-0 min-w-[78px] max-w-[116px] ${
                  isSingleActive
                    ? 'bg-violet-500/20 border-violet-500 text-white shadow-md shadow-violet-500/10'
                    : isFinished
                    ? 'bg-zinc-900 border-violet-500/40 text-violet-300'
                    : 'bg-zinc-900/80 border-zinc-800 text-zinc-400 hover:border-zinc-700'
                }`}
              >
                <div className="flex items-center gap-1 max-w-full">
                  <Dumbbell className="w-2.5 h-2.5 text-violet-400 shrink-0" />
                  <span className="text-[11px] font-bold truncate">{log.variantName}</span>
                  {isFinished && <Check className="w-3 h-3 text-emerald-400 stroke-[3] shrink-0" />}
                </div>
                <span className={`text-[9px] font-mono font-medium ${isFinished ? 'text-emerald-400' : 'text-zinc-500'}`}>
                  {doneS}/{totalS} serie
                </span>
              </button>
            );
          })}

          {/* Quick Add Standalone Exercise Tab Button */}
          <button
            type="button"
            onClick={openAddStandaloneModal}
            className="py-1.5 px-2.5 rounded-xl border border-dashed border-violet-500/50 bg-violet-500/10 hover:bg-violet-500/20 text-violet-300 hover:text-white text-center transition-all flex flex-col items-center justify-center shrink-0 min-w-[74px]"
            title="Aggiungi un esercizio singolo fuori dalla super serie"
          >
            <div className="flex items-center gap-1">
              <Plus className="w-3 h-3 text-violet-400 stroke-[3]" />
              <span className="text-[11px] font-black">Singolo</span>
            </div>
            <span className="text-[9px] text-violet-400/80 font-medium">Fuori SS</span>
          </button>

          {/* Metcon tab */}
          <button
            type="button"
            onClick={() => setActiveTab('metcon')}
            className={`py-1.5 px-2.5 rounded-xl border text-center transition-all flex flex-col items-center justify-center shrink-0 min-w-[70px] ${
              activeTab === 'metcon'
                ? 'bg-orange-500/20 border-orange-500 text-white shadow-md shadow-orange-500/10'
                : activeSession.metconLog?.roundsCompleted
                ? 'bg-zinc-900 border-orange-500/40 text-orange-400'
                : 'bg-zinc-900/80 border-zinc-800 text-zinc-400 hover:border-zinc-700'
            }`}
          >
            <div className="flex items-center gap-1">
              <Flame className="w-3 h-3 text-orange-400 fill-current" />
              <span className="text-[11px] font-bold">Metcon</span>
            </div>
            <span className="text-[9px] text-zinc-500 font-mono">
              {activeSession.metconLog ? `${activeSession.metconLog.roundsCompleted || 0} giri` : 'Opzionale'}
            </span>
          </button>

          {/* Cardio tab */}
          <button
            type="button"
            onClick={() => setActiveTab('cardio')}
            className={`py-1.5 px-2.5 rounded-xl border text-center transition-all flex flex-col items-center justify-center shrink-0 min-w-[65px] ${
              activeTab === 'cardio'
                ? 'bg-cyan-500/20 border-cyan-500 text-white shadow-md shadow-cyan-500/10'
                : activeSession.cardioLog?.durationMin
                ? 'bg-zinc-900 border-cyan-500/40 text-cyan-400'
                : 'bg-zinc-900/80 border-zinc-800 text-zinc-400 hover:border-zinc-700'
            }`}
          >
            <div className="flex items-center gap-1">
              <Activity className="w-3 h-3 text-cyan-400" />
              <span className="text-[11px] font-bold">Cardio</span>
            </div>
            <span className="text-[9px] text-zinc-500 font-mono">
              {activeSession.cardioLog?.durationMin ? `${activeSession.cardioLog.durationMin}'` : 'Opz.'}
            </span>
          </button>
        </div>
      </nav>

      {/* Main Content Area: Super Set Pair View */}
      {activeTab.startsWith('pair-') && currentPairGroup && primaryLog && (
        <div className="space-y-2.5 w-full">
          {/* Pair Banner & Mode Toggle */}
          <div className="bg-zinc-900 border border-zinc-800/90 rounded-2xl p-2.5 sm:p-3 flex items-center justify-between gap-2 shadow-sm w-full">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className="w-5 h-5 rounded-lg bg-emerald-500/20 text-emerald-400 font-black text-xs flex items-center justify-center border border-emerald-500/30 shrink-0">
                  {currentPairGroup.pairCode}
                </span>
                <h2 className="text-xs sm:text-sm font-bold text-white tracking-wide truncate">
                  {currentPairGroup.isSuperSet ? 'Super Serie' : 'Esercizio Singolo'}
                </h2>
              </div>
              <p className="text-[10px] text-zinc-400 mt-0.5 truncate">
                {maxRounds} giri • 1° Fond. + 2° Metab.
              </p>
            </div>

            {/* View Mode Toggle: Focus (Zero-scroll) vs All Rounds */}
            <div className="flex items-center gap-1 bg-zinc-950 p-1 rounded-xl border border-zinc-800 shrink-0">
              <button
                type="button"
                onClick={() => setViewMode('focus')}
                className={`px-2 py-1 rounded-lg text-[11px] font-bold transition-all flex items-center gap-1 ${
                  viewMode === 'focus'
                    ? 'bg-emerald-500 text-zinc-950 shadow-sm'
                    : 'text-zinc-400 hover:text-white'
                }`}
                title="Modalità Giro Singolo: zero scroll"
              >
                <Layers className="w-3 h-3" />
                <span>Focus</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('matrix')}
                className={`px-2 py-1 rounded-lg text-[11px] font-bold transition-all flex items-center gap-1 ${
                  viewMode === 'matrix'
                    ? 'bg-emerald-500 text-zinc-950 shadow-sm'
                    : 'text-zinc-400 hover:text-white'
                }`}
                title="Visualizza tutti i giri in tabella"
              >
                <LayoutGrid className="w-3 h-3" />
                <span>Tutti</span>
              </button>
            </div>
          </div>

          {/* MODE 1: ZERO-SCROLL ROUND-BY-ROUND FOCUS (Default) */}
          {viewMode === 'focus' && (
            <div className="space-y-2.5 animate-in fade-in duration-150 w-full">
              {/* Round Stepper Pills - Compact and guaranteed to fit */}
              <div className="grid grid-cols-4 gap-1 w-full">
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
                      className={`py-1.5 px-0.5 rounded-xl border text-center transition-all flex items-center justify-center gap-1 font-bold text-[11px] min-w-0 ${
                        isCurrent
                          ? 'bg-zinc-800 border-emerald-400 text-white shadow-md shadow-emerald-500/10 ring-1 ring-emerald-500/40'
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
                      <span className="truncate">Giro {rIdx + 1}</span>
                    </button>
                  );
                })}
              </div>

              {/* ACTIVE ROUND CONTAINER (Both exercises fit entirely in mobile view!) */}
              <div className="bg-zinc-900/90 border border-zinc-800 rounded-3xl p-3 sm:p-3.5 shadow-xl space-y-2.5 w-full box-border">
                {/* Header for Active Round */}
                <div className="flex items-center justify-between pb-2 border-b border-zinc-800/80">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="text-xs font-black text-emerald-400 uppercase tracking-wider shrink-0">
                      Giro {currentRoundIdx + 1} di {maxRounds}
                    </span>
                    {isCurrentRoundCompleted && (
                      <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 flex items-center gap-0.5 shrink-0">
                        <Check className="w-2.5 h-2.5 stroke-[3]" /> Fatto
                      </span>
                    )}
                  </div>

                  {/* Button for Pausa with Next Up preview */}
                  <button
                    type="button"
                    onClick={() =>
                      startRestTimer(
                        105,
                        `Recupero Coppia ${currentPairGroup.pairCode}`,
                        buildNextUpForPair(activePairIndex, currentRoundIdx)
                      )
                    }
                    className="text-[11px] font-bold text-zinc-300 hover:text-emerald-400 bg-zinc-800 px-2.5 py-1 rounded-lg border border-zinc-700 flex items-center gap-1 shrink-0"
                  >
                    <Timer className="w-3 h-3 text-emerald-400" />
                    <span>Riposo</span>
                  </button>
                </div>

                {/* 1° Esercizio: Fondamentale (High-speed tap targets) */}
                {primarySet && (
                  <div
                    className={`p-3 rounded-2xl border transition-all w-full box-border ${
                      primarySet.completed
                        ? 'bg-emerald-950/25 border-emerald-500/50'
                        : 'bg-zinc-950/75 border-zinc-800 hover:border-zinc-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1.5 mb-2.5">
                      <div className="flex items-center gap-1.5 min-w-0 flex-1">
                        <span className="px-1.5 py-0.5 rounded-md text-[9px] font-black bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 uppercase shrink-0">
                          1° Fond. ({primarySet.targetReps || 5}r)
                        </span>
                        <h3 className="font-bold text-sm text-white truncate">
                          {primaryLog.variantName}
                        </h3>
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
                        className="p-1 text-zinc-400 hover:text-emerald-400 rounded-lg hover:bg-zinc-800 flex items-center gap-0.5 text-[10px] shrink-0"
                        title="Varia esercizio / vedi varianti"
                      >
                        <ArrowRightLeft className="w-3 h-3" />
                        <span>Varia</span>
                      </button>
                    </div>

                    {pProgression && pProgression.type === 'increase' && (
                      <div className="mb-2 p-1.5 bg-emerald-500/10 border border-emerald-500/30 rounded-xl text-[10px] text-emerald-300 flex items-center gap-1.5">
                        <Sparkles className="w-3 h-3 text-emerald-400 shrink-0" />
                        <span className="truncate">{pProgression.badgeText}: {pProgression.message}</span>
                      </div>
                    )}

                    {/* Controls Row: Oversized Weight, Clickable Reps, and Big Check */}
                    <div className="flex items-center justify-between gap-1 sm:gap-2 w-full max-w-full">
                      {/* Weight Controller */}
                      <div className="flex items-center bg-zinc-900 rounded-xl border border-zinc-700/80 p-0.5 shadow-inner shrink-0">
                        <button
                          type="button"
                          onClick={() => handleWeightChange(currentPairGroup.primaryLogIndex, currentRoundIdx, -2.5)}
                          className="w-8 h-9 xs:w-9 xs:h-10 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs font-bold text-zinc-200 flex items-center justify-center active:scale-90"
                          aria-label="Diminuisci peso"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setDirectWeightModal({
                              exerciseIdx: currentPairGroup.primaryLogIndex,
                              setIdx: currentRoundIdx,
                              currentWeight: primarySet.actualWeight,
                              exerciseName: primaryLog.variantName
                            });
                            setDirectWeightValue(primarySet.actualWeight);
                            setPropagateToAllSets(true);
                          }}
                          className="text-center px-1.5 py-1 hover:bg-zinc-800 rounded min-w-[48px] xs:min-w-[54px]"
                          title="Tocca per inserire peso esatto"
                        >
                          <span className="text-sm xs:text-base font-black font-mono text-white">
                            {primarySet.actualWeight}
                          </span>
                          <span className="text-[9px] text-zinc-400 ml-0.5">kg</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleWeightChange(currentPairGroup.primaryLogIndex, currentRoundIdx, +2.5)}
                          className="w-8 h-9 xs:w-9 xs:h-10 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs font-bold text-zinc-200 flex items-center justify-center active:scale-90"
                          aria-label="Aumenta peso"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {/* Reps Controller (tappable for direct input) */}
                      <div className="flex items-center bg-zinc-900 rounded-xl border border-zinc-700/80 p-0.5 shadow-inner shrink-0">
                        <button
                          type="button"
                          onClick={() => handleRepsChange(currentPairGroup.primaryLogIndex, currentRoundIdx, -1)}
                          className="w-8 h-9 xs:w-9 xs:h-10 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs font-bold text-zinc-200 flex items-center justify-center active:scale-90"
                          aria-label="Diminuisci ripetizioni"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setDirectRepsModal({
                              exerciseIdx: currentPairGroup.primaryLogIndex,
                              setIdx: currentRoundIdx,
                              currentReps: primarySet.actualReps,
                              exerciseName: primaryLog.variantName
                            });
                            setDirectRepsValue(primarySet.actualReps);
                            setPropagateRepsToAllSets(true);
                          }}
                          className="text-center px-1 py-1 hover:bg-zinc-800 rounded min-w-[34px] xs:min-w-[38px]"
                          title="Tocca per inserire ripetizioni esatte"
                        >
                          <span className="text-sm xs:text-base font-black font-mono text-white">
                            {primarySet.actualReps}
                          </span>
                          <span className="text-[9px] text-zinc-400 ml-0.5">r</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleRepsChange(currentPairGroup.primaryLogIndex, currentRoundIdx, +1)}
                          className="w-8 h-9 xs:w-9 xs:h-10 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs font-bold text-zinc-200 flex items-center justify-center active:scale-90"
                          aria-label="Aumenta ripetizioni"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {/* Complete Button */}
                      <button
                        type="button"
                        onClick={() => toggleSetCompleted(activePairIndex, currentPairGroup.primaryLogIndex, currentRoundIdx)}
                        className={`h-9 xs:h-10 px-2.5 xs:px-3.5 rounded-xl font-black text-xs flex items-center gap-1 transition-all active:scale-95 shrink-0 ${
                          primarySet.completed
                            ? 'bg-emerald-500 text-zinc-950 shadow-md shadow-emerald-500/20 ring-2 ring-emerald-400'
                            : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700 hover:text-white border border-zinc-700'
                        }`}
                        aria-label={primarySet.completed ? 'Serie completata' : 'Completa serie'}
                      >
                        <Check className="w-4 h-4 stroke-[3]" />
                        <span className="text-[11px]">{primarySet.completed ? 'Fatto' : 'Fatto?'}</span>
                      </button>
                    </div>
                  </div>
                )}

                {/* Connector Strip between 1° and 2° exercise */}
                {secondaryLog && secondarySet && (
                  <div className="flex items-center justify-center gap-2 py-0 text-[9px] font-bold text-zinc-500 uppercase tracking-widest">
                    <span className="h-px bg-zinc-800 flex-1" />
                    <span>Subito dopo • No recupero</span>
                    <span className="h-px bg-zinc-800 flex-1" />
                  </div>
                )}

                {/* 2° Esercizio: Metabolico (High-speed tap targets) */}
                {secondaryLog && secondarySet && currentPairGroup.secondaryLogIndex !== undefined && (
                  <div
                    className={`p-3 rounded-2xl border transition-all w-full box-border ${
                      secondarySet.completed
                        ? 'bg-amber-950/25 border-amber-500/50'
                        : 'bg-zinc-950/75 border-zinc-800 hover:border-zinc-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1.5 mb-2.5">
                      <div className="flex items-center gap-1.5 min-w-0 flex-1">
                        <span className="px-1.5 py-0.5 rounded-md text-[9px] font-black bg-amber-500/20 text-amber-300 border border-amber-500/30 uppercase shrink-0">
                          2° Metab. ({secondarySet.targetReps || 10}r)
                        </span>
                        <h3 className="font-bold text-sm text-white truncate">
                          {secondaryLog.variantName}
                        </h3>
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
                        className="p-1 text-zinc-400 hover:text-amber-400 rounded-lg hover:bg-zinc-800 flex items-center gap-0.5 text-[10px] shrink-0"
                        title="Varia esercizio / vedi varianti"
                      >
                        <ArrowRightLeft className="w-3 h-3" />
                        <span>Varia</span>
                      </button>
                    </div>

                    {sProgression && sProgression.type === 'increase' && (
                      <div className="mb-2 p-1.5 bg-amber-500/10 border border-amber-500/30 rounded-xl text-[10px] text-amber-300 flex items-center gap-1.5">
                        <Sparkles className="w-3 h-3 text-amber-400 shrink-0" />
                        <span className="truncate">{sProgression.badgeText}: {sProgression.message}</span>
                      </div>
                    )}

                    {/* Controls Row: Oversized Weight, Clickable Reps, and Big Check */}
                    <div className="flex items-center justify-between gap-1 sm:gap-2 w-full max-w-full">
                      {/* Weight Controller */}
                      <div className="flex items-center bg-zinc-900 rounded-xl border border-zinc-700/80 p-0.5 shadow-inner shrink-0">
                        <button
                          type="button"
                          onClick={() => handleWeightChange(currentPairGroup.secondaryLogIndex!, currentRoundIdx, -2)}
                          className="w-8 h-9 xs:w-9 xs:h-10 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs font-bold text-zinc-200 flex items-center justify-center active:scale-90"
                          aria-label="Diminuisci peso"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setDirectWeightModal({
                              exerciseIdx: currentPairGroup.secondaryLogIndex!,
                              setIdx: currentRoundIdx,
                              currentWeight: secondarySet.actualWeight,
                              exerciseName: secondaryLog.variantName
                            });
                            setDirectWeightValue(secondarySet.actualWeight);
                            setPropagateToAllSets(true);
                          }}
                          className="text-center px-1.5 py-1 hover:bg-zinc-800 rounded min-w-[48px] xs:min-w-[54px]"
                          title="Tocca per inserire peso esatto"
                        >
                          <span className="text-sm xs:text-base font-black font-mono text-white">
                            {secondarySet.actualWeight}
                          </span>
                          <span className="text-[9px] text-zinc-400 ml-0.5">kg</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleWeightChange(currentPairGroup.secondaryLogIndex!, currentRoundIdx, +2)}
                          className="w-8 h-9 xs:w-9 xs:h-10 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs font-bold text-zinc-200 flex items-center justify-center active:scale-90"
                          aria-label="Aumenta peso"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {/* Reps Controller */}
                      <div className="flex items-center bg-zinc-900 rounded-xl border border-zinc-700/80 p-0.5 shadow-inner shrink-0">
                        <button
                          type="button"
                          onClick={() => handleRepsChange(currentPairGroup.secondaryLogIndex!, currentRoundIdx, -1)}
                          className="w-8 h-9 xs:w-9 xs:h-10 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs font-bold text-zinc-200 flex items-center justify-center active:scale-90"
                          aria-label="Diminuisci ripetizioni"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setDirectRepsModal({
                              exerciseIdx: currentPairGroup.secondaryLogIndex!,
                              setIdx: currentRoundIdx,
                              currentReps: secondarySet.actualReps,
                              exerciseName: secondaryLog.variantName
                            });
                            setDirectRepsValue(secondarySet.actualReps);
                            setPropagateRepsToAllSets(true);
                          }}
                          className="text-center px-1 py-1 hover:bg-zinc-800 rounded min-w-[34px] xs:min-w-[38px]"
                          title="Tocca per inserire ripetizioni esatte"
                        >
                          <span className="text-sm xs:text-base font-black font-mono text-white">
                            {secondarySet.actualReps}
                          </span>
                          <span className="text-[9px] text-zinc-400 ml-0.5">r</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleRepsChange(currentPairGroup.secondaryLogIndex!, currentRoundIdx, +1)}
                          className="w-8 h-9 xs:w-9 xs:h-10 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs font-bold text-zinc-200 flex items-center justify-center active:scale-90"
                          aria-label="Aumenta ripetizioni"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {/* Complete Button */}
                      <button
                        type="button"
                        onClick={() => toggleSetCompleted(activePairIndex, currentPairGroup.secondaryLogIndex!, currentRoundIdx)}
                        className={`h-9 xs:h-10 px-2.5 xs:px-3.5 rounded-xl font-black text-xs flex items-center gap-1 transition-all active:scale-95 shrink-0 ${
                          secondarySet.completed
                            ? 'bg-amber-500 text-zinc-950 shadow-md shadow-amber-500/20 ring-2 ring-amber-400'
                            : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700 hover:text-white border border-zinc-700'
                        }`}
                        aria-label={secondarySet.completed ? 'Serie completata' : 'Completa serie'}
                      >
                        <Check className="w-4 h-4 stroke-[3]" />
                        <span className="text-[11px]">{secondarySet.completed ? 'Fatto' : 'Fatto?'}</span>
                      </button>
                    </div>
                  </div>
                )}

                {/* ONE-TAP COMPLETE ROUND & LAUNCH FOCUS REST CTA */}
                {!isCurrentRoundCompleted && (
                  <button
                    type="button"
                    onClick={() => handleCompleteCurrentRound(activePairIndex, currentRoundIdx)}
                    className="w-full py-3 bg-emerald-500 hover:bg-emerald-400 active:scale-98 text-zinc-950 font-black text-xs uppercase tracking-wider rounded-2xl shadow-lg shadow-emerald-500/20 flex items-center justify-center gap-2 transition-all"
                  >
                    <CheckCircle2 className="w-4 h-4 stroke-[2.5]" />
                    <span>
                      Completa Giro {currentRoundIdx + 1} & Avvia Riposo
                    </span>
                  </button>
                )}

                {/* Round Completion & Navigation Banner */}
                {isCurrentRoundCompleted && currentRoundIdx < maxRounds - 1 && (
                  <div className="p-2.5 bg-emerald-500/15 border border-emerald-500/30 rounded-2xl flex items-center justify-between gap-2 animate-in fade-in">
                    <div className="text-xs min-w-0 flex-1">
                      <span className="font-bold text-emerald-300 block truncate">Giro {currentRoundIdx + 1} completato!</span>
                      <span className="text-zinc-400 text-[10px] block truncate">Recupera e passa al prossimo giro.</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setPairActiveRound(curr => ({ ...curr, [activePairIndex]: currentRoundIdx + 1 }))}
                      className="px-2.5 py-1.5 bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-black text-xs rounded-xl flex items-center gap-1 shadow-sm active:scale-95 shrink-0"
                    >
                      <span>Giro {currentRoundIdx + 2}</span>
                      <ChevronRight className="w-3 h-3 stroke-[3]" />
                    </button>
                  </div>
                )}

                {/* All Rounds in Pair Completed Banner */}
                {allRoundsInPairCompleted && (
                  <div className="p-3 bg-gradient-to-r from-emerald-500/20 to-teal-500/20 border border-emerald-500/40 rounded-2xl text-center space-y-2 animate-in zoom-in-95">
                    <div className="flex items-center justify-center gap-1.5 text-emerald-300 font-black text-xs sm:text-sm">
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                      <span>Coppia {currentPairGroup.pairCode} Completata!</span>
                    </div>
                    <p className="text-[11px] text-zinc-300">
                      Tutti i {maxRounds} giri terminati.
                    </p>
                    {activePairIndex < pairGroups.length - 1 ? (
                      <button
                        type="button"
                        onClick={() => setActiveTab(`pair-${activePairIndex + 1}`)}
                        className="w-full py-2.5 bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-black text-xs rounded-xl flex items-center justify-center gap-1 shadow-md shadow-emerald-500/20"
                      >
                        <span>Passa alla Coppia {pairGroups[activePairIndex + 1].pairCode}</span>
                        <ChevronRight className="w-3.5 h-3.5 stroke-[3]" />
                      </button>
                    ) : standaloneItems.length > 0 ? (
                      <button
                        type="button"
                        onClick={() => setActiveTab(`single-${standaloneItems[0].logIndex}`)}
                        className="w-full py-2.5 bg-violet-500 hover:bg-violet-400 text-zinc-950 font-black text-xs rounded-xl flex items-center justify-center gap-1 shadow-md shadow-violet-500/20"
                      >
                        <Dumbbell className="w-3.5 h-3.5" />
                        <span>Passa a {standaloneItems[0].log.variantName}</span>
                        <ChevronRight className="w-3.5 h-3.5 stroke-[3]" />
                      </button>
                    ) : activeSession.metconLog ? (
                      <button
                        type="button"
                        onClick={() => setActiveTab('metcon')}
                        className="w-full py-2.5 bg-orange-500 hover:bg-orange-400 text-zinc-950 font-black text-xs rounded-xl flex items-center justify-center gap-1 shadow-md shadow-orange-500/20"
                      >
                        <Flame className="w-3.5 h-3.5 fill-current" />
                        <span>Vai al Circuito Metcon Finisher</span>
                        <ChevronRight className="w-3.5 h-3.5 stroke-[3]" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setShowFinishConfirm(true)}
                        className="w-full py-2.5 bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-black text-xs rounded-xl flex items-center justify-center gap-1 shadow-md shadow-emerald-500/20"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Termina Allenamento</span>
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Ultra-Compact Collapsible 4-Round Summary Strip */}
              {showSecondaryDetails && (
                <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-2 w-full">
                  <div className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider mb-1.5 flex items-center justify-between">
                    <span>Riepilogo Giri Coppia {currentPairGroup.pairCode}</span>
                    <span className="text-emerald-400 font-mono">
                      {primaryLog.sets.filter(s => s.completed).length}/{maxRounds} giri
                    </span>
                  </div>

                  <div className="grid grid-cols-4 gap-1 w-full">
                    {Array.from({ length: maxRounds }).map((_, rIdx) => {
                      const pS = primaryLog.sets[rIdx];
                      const sS = secondaryLog?.sets[rIdx];
                      const bothDone = pS?.completed && (!sS || sS.completed);

                      return (
                        <div
                          key={rIdx}
                          onClick={() => setPairActiveRound(curr => ({ ...curr, [activePairIndex]: rIdx }))}
                          className={`p-1 rounded-xl border text-xs cursor-pointer transition-colors min-w-0 ${
                            rIdx === currentRoundIdx
                              ? 'bg-zinc-800 border-emerald-400/80 ring-1 ring-emerald-500/30'
                              : bothDone
                              ? 'bg-emerald-950/20 border-emerald-500/30'
                              : 'bg-zinc-950/50 border-zinc-800/80 hover:border-zinc-700'
                          }`}
                        >
                          <div className="flex items-center justify-between text-[9px] font-bold text-zinc-400 mb-0.5">
                            <span>G{rIdx + 1}</span>
                            {bothDone && <Check className="w-2.5 h-2.5 text-emerald-400 stroke-[3] shrink-0" />}
                          </div>
                          <div className="text-[10px] font-mono text-zinc-200 truncate leading-tight">
                            {pS ? `${pS.actualWeight}k` : '-'}
                          </div>
                          {sS && (
                            <div className="text-[10px] font-mono text-amber-300 truncate leading-tight">
                              {sS.actualWeight}k
                            </div>
                          )}
                        </div>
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
                Ogni giro accoppia subito il 1° Fondamentale ed il 2° Metabolico:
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
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="text-xs font-black text-zinc-300 flex items-center gap-1.5">
                        <span className="w-4 h-4 rounded bg-zinc-800 text-zinc-300 flex items-center justify-center text-[9px] font-bold">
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

                    {/* 1° Ex in Round */}
                    {pSet && (
                      <div className="p-2 rounded-xl bg-zinc-950/60 border border-zinc-800/80 mb-1.5 flex items-center justify-between gap-1 w-full max-w-full">
                        <div className="min-w-0 flex-1">
                          <div className="text-[8px] font-bold uppercase text-emerald-400">1° Fond.</div>
                          <div className="text-xs font-bold text-white truncate">{primaryLog.variantName}</div>
                        </div>

                        {/* Weight */}
                        <div className="flex items-center bg-zinc-900 rounded-lg border border-zinc-700/60 p-0.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleWeightChange(currentPairGroup.primaryLogIndex, rIdx, -2.5)}
                            className="w-6 h-6 rounded bg-zinc-800 hover:bg-zinc-700 text-xs font-bold text-zinc-200 flex items-center justify-center"
                          >
                            -
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setDirectWeightModal({
                                exerciseIdx: currentPairGroup.primaryLogIndex,
                                setIdx: rIdx,
                                currentWeight: pSet.actualWeight,
                                exerciseName: primaryLog.variantName
                              });
                              setDirectWeightValue(pSet.actualWeight);
                              setPropagateToAllSets(true);
                            }}
                            className="px-1 text-[11px] font-bold font-mono text-white min-w-[36px] text-center hover:bg-zinc-800 rounded"
                            title="Tocca per modificare carico"
                          >
                            {pSet.actualWeight}k
                          </button>
                          <button
                            type="button"
                            onClick={() => handleWeightChange(currentPairGroup.primaryLogIndex, rIdx, +2.5)}
                            className="w-6 h-6 rounded bg-zinc-800 hover:bg-zinc-700 text-xs font-bold text-zinc-200 flex items-center justify-center"
                          >
                            +
                          </button>
                        </div>

                        {/* Reps */}
                        <div className="flex items-center bg-zinc-900 rounded-lg border border-zinc-700/60 p-0.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleRepsChange(currentPairGroup.primaryLogIndex, rIdx, -1)}
                            className="w-6 h-6 rounded bg-zinc-800 hover:bg-zinc-700 text-xs font-bold text-zinc-200 flex items-center justify-center"
                          >
                            -
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setDirectRepsModal({
                                exerciseIdx: currentPairGroup.primaryLogIndex,
                                setIdx: rIdx,
                                currentReps: pSet.actualReps,
                                exerciseName: primaryLog.variantName
                              });
                              setDirectRepsValue(pSet.actualReps);
                              setPropagateRepsToAllSets(true);
                            }}
                            className="px-0.5 text-[11px] font-bold font-mono text-white min-w-[26px] text-center hover:bg-zinc-800 rounded"
                            title="Tocca per modificare ripetizioni"
                          >
                            {pSet.actualReps}r
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRepsChange(currentPairGroup.primaryLogIndex, rIdx, +1)}
                            className="w-6 h-6 rounded bg-zinc-800 hover:bg-zinc-700 text-xs font-bold text-zinc-200 flex items-center justify-center"
                          >
                            +
                          </button>
                        </div>

                        {/* Check */}
                        <button
                          type="button"
                          onClick={() => toggleSetCompleted(activePairIndex, currentPairGroup.primaryLogIndex, rIdx)}
                          className={`w-7 h-7 rounded-lg flex items-center justify-center transition-all shrink-0 ${
                            pSet.completed
                              ? 'bg-emerald-500 text-zinc-950'
                              : 'bg-zinc-800 text-zinc-500 hover:text-white'
                          }`}
                        >
                          <Check className="w-3.5 h-3.5 stroke-[3]" />
                        </button>
                      </div>
                    )}

                    {/* 2° Ex in Round */}
                    {sSet && currentPairGroup.secondaryLogIndex !== undefined && (
                      <div className="p-2 rounded-xl bg-zinc-950/60 border border-zinc-800/80 flex items-center justify-between gap-1 w-full max-w-full">
                        <div className="min-w-0 flex-1">
                          <div className="text-[8px] font-bold uppercase text-amber-400">2° Metab.</div>
                          <div className="text-xs font-bold text-white truncate">{secondaryLog?.variantName}</div>
                        </div>

                        {/* Weight */}
                        <div className="flex items-center bg-zinc-900 rounded-lg border border-zinc-700/60 p-0.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleWeightChange(currentPairGroup.secondaryLogIndex!, rIdx, -2)}
                            className="w-6 h-6 rounded bg-zinc-800 hover:bg-zinc-700 text-xs font-bold text-zinc-200 flex items-center justify-center"
                          >
                            -
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setDirectWeightModal({
                                exerciseIdx: currentPairGroup.secondaryLogIndex!,
                                setIdx: rIdx,
                                currentWeight: sSet.actualWeight,
                                exerciseName: secondaryLog?.variantName || ''
                              });
                              setDirectWeightValue(sSet.actualWeight);
                              setPropagateToAllSets(true);
                            }}
                            className="px-1 text-[11px] font-bold font-mono text-white min-w-[36px] text-center hover:bg-zinc-800 rounded"
                            title="Tocca per modificare carico"
                          >
                            {sSet.actualWeight}k
                          </button>
                          <button
                            type="button"
                            onClick={() => handleWeightChange(currentPairGroup.secondaryLogIndex!, rIdx, +2)}
                            className="w-6 h-6 rounded bg-zinc-800 hover:bg-zinc-700 text-xs font-bold text-zinc-200 flex items-center justify-center"
                          >
                            +
                          </button>
                        </div>

                        {/* Reps */}
                        <div className="flex items-center bg-zinc-900 rounded-lg border border-zinc-700/60 p-0.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleRepsChange(currentPairGroup.secondaryLogIndex!, rIdx, -1)}
                            className="w-6 h-6 rounded bg-zinc-800 hover:bg-zinc-700 text-xs font-bold text-zinc-200 flex items-center justify-center"
                          >
                            -
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setDirectRepsModal({
                                exerciseIdx: currentPairGroup.secondaryLogIndex!,
                                setIdx: rIdx,
                                currentReps: sSet.actualReps,
                                exerciseName: secondaryLog?.variantName || ''
                              });
                              setDirectRepsValue(sSet.actualReps);
                              setPropagateRepsToAllSets(true);
                            }}
                            className="px-0.5 text-[11px] font-bold font-mono text-white min-w-[26px] text-center hover:bg-zinc-800 rounded"
                            title="Tocca per modificare ripetizioni"
                          >
                            {sSet.actualReps}r
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRepsChange(currentPairGroup.secondaryLogIndex!, rIdx, +1)}
                            className="w-6 h-6 rounded bg-zinc-800 hover:bg-zinc-700 text-xs font-bold text-zinc-200 flex items-center justify-center"
                          >
                            +
                          </button>
                        </div>

                        {/* Check */}
                        <button
                          type="button"
                          onClick={() => toggleSetCompleted(activePairIndex, currentPairGroup.secondaryLogIndex!, rIdx)}
                          className={`w-7 h-7 rounded-lg flex items-center justify-center transition-all shrink-0 ${
                            sSet.completed
                              ? 'bg-amber-500 text-zinc-950'
                              : 'bg-zinc-800 text-zinc-500 hover:text-white'
                          }`}
                        >
                          <Check className="w-3.5 h-3.5 stroke-[3]" />
                        </button>
                      </div>
                    )}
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
                <span>Esercizio Singolo</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            ) : activeSession.metconLog ? (
              <button
                type="button"
                onClick={() => setActiveTab('metcon')}
                className="py-2 px-3 bg-orange-500/20 hover:bg-orange-500/30 border border-orange-500/40 rounded-xl text-xs font-bold text-orange-300 flex items-center gap-1 shrink-0"
              >
                <Flame className="w-3.5 h-3.5 fill-current" />
                <span>Metcon Finisher</span>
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

      {/* STANDALONE SINGLE EXERCISE VIEW (Outside Super Series) */}
      {activeTab.startsWith('single-') && activeStandaloneItem && (() => {
        const sLog = activeStandaloneItem.log;
        const sIdx = activeStandaloneItem.logIndex;
        const sVar = variants.find(v => v.id === sLog.variantId);
        const sStats = variantWeights[sLog.variantId];
        const muscleMeta = sVar ? MUSCLE_GROUPS[sVar.muscleGroup] : null;
        const stepKg = sVar?.suggestedStepKg || (sLog.isFondamentale ? 2.5 : 2);
        const doneCount = sLog.sets.filter(s => s.completed).length;
        const allDone = sLog.sets.length > 0 && doneCount === sLog.sets.length;
        const isConfirmingDelete = confirmRemoveStandaloneIdx === sIdx;

        return (
          <div className="space-y-2.5 animate-in fade-in duration-150 w-full">
            {/* Standalone Exercise Header Card */}
            <div className="bg-zinc-900 border border-violet-500/30 rounded-3xl p-3 sm:p-4 shadow-xl space-y-2.5 w-full box-border">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 flex-wrap mb-1">
                    <span className="px-1.5 py-0.5 rounded-md text-[9px] font-black bg-violet-500/20 text-violet-300 border border-violet-500/30 uppercase tracking-wider shrink-0">
                      Singolo • Fuori Super Serie
                    </span>
                    {muscleMeta && (
                      <span className="px-1.5 py-0.5 rounded-md text-[9px] font-semibold bg-zinc-800 text-zinc-300 border border-zinc-700/70 shrink-0">
                        {muscleMeta.icon} {muscleMeta.shortLabel}
                      </span>
                    )}
                  </div>
                  <h2 className="text-sm sm:text-base font-bold text-white truncate">
                    {sLog.variantName}
                  </h2>
                  <div className="flex items-center gap-3 text-[10px] text-zinc-400 mt-0.5 flex-wrap">
                    <span className="flex items-center gap-1 text-amber-400 font-bold">
                      <Trophy className="w-3 h-3" />
                      PR: {sStats?.maxWeightKg ? `${sStats.maxWeightKg} kg` : '--'}
                    </span>
                    <span>
                      Ultimo: <strong className="text-zinc-200">{sStats?.lastUsedWeightKg ? `${sStats.lastUsedWeightKg} kg` : '--'}</strong>
                    </span>
                    <span>
                      Step: <strong className="text-violet-300">±{stepKg} kg</strong>
                    </span>
                  </div>
                </div>

                {/* Actions: Swap, Rest, Remove */}
                <div className="flex items-center gap-1 shrink-0">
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
                    className="px-2 py-1 text-zinc-300 hover:text-violet-300 bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 rounded-xl flex items-center gap-1 text-[10px] font-bold transition-colors"
                    title="Cambia esercizio"
                  >
                    <ArrowRightLeft className="w-3 h-3" />
                    <span>Varia</span>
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
                    className="p-1.5 text-zinc-400 hover:text-red-400 bg-zinc-800 hover:bg-red-500/15 border border-zinc-700 rounded-xl transition-colors"
                    title="Rimuovi esercizio singolo"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Inline Remove Confirmation if sets already completed */}
              {isConfirmingDelete && (
                <div className="p-2.5 bg-red-950/40 border border-red-500/40 rounded-2xl flex items-center justify-between gap-2 text-xs">
                  <span className="text-red-200 font-medium text-[11px]">
                    Rimuovere esercizio e le {doneCount} serie completate?
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setConfirmRemoveStandaloneIdx(null)}
                      className="px-2.5 py-1 rounded-lg bg-zinc-800 text-zinc-300 text-[10px] font-bold"
                    >
                      Annulla
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemoveStandaloneExercise(sIdx)}
                      className="px-2.5 py-1 rounded-lg bg-red-500 text-white text-[10px] font-bold"
                    >
                      Rimuovi
                    </button>
                  </div>
                </div>
              )}

              {/* Live Set Counter Bar + Focus/Tutte Toggle */}
              <div className="flex items-center justify-between gap-2 pt-2 border-t border-zinc-800/80">
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-bold text-zinc-300">
                    Serie: <strong className="text-violet-300 font-mono">{doneCount}/{sLog.sets.length}</strong>
                  </span>
                  <div className="flex items-center bg-zinc-950 rounded-xl border border-zinc-800 p-0.5">
                    <button
                      type="button"
                      disabled={sLog.sets.length <= 1}
                      onClick={() => handleRemoveStandaloneSet(sIdx, sLog.sets.length - 1)}
                      className="w-6 h-6 rounded-lg bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-xs font-bold text-zinc-200 flex items-center justify-center"
                      title="Rimuovi ultima serie"
                    >
                      <Minus className="w-3 h-3" />
                    </button>
                    <span className="px-2 text-[11px] font-mono font-bold text-white">
                      {sLog.sets.length}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleAddStandaloneSet(sIdx)}
                      className="w-6 h-6 rounded-lg bg-violet-500/20 hover:bg-violet-500/30 text-xs font-bold text-violet-300 flex items-center justify-center border border-violet-500/30"
                      title="Aggiungi serie"
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                  </div>
                </div>

                {/* Focus / Tutte Mode Toggle */}
                <div className="flex items-center gap-1 bg-zinc-950 p-1 rounded-xl border border-zinc-800 shrink-0">
                  <button
                    type="button"
                    onClick={() => setViewMode('focus')}
                    className={`px-2 py-0.5 rounded-lg text-[10px] font-bold transition-all flex items-center gap-1 ${
                      viewMode === 'focus' ? 'bg-violet-500 text-zinc-950' : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    <Layers className="w-3 h-3" />
                    <span>Focus</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('matrix')}
                    className={`px-2 py-0.5 rounded-lg text-[10px] font-bold transition-all flex items-center gap-1 ${
                      viewMode === 'matrix' ? 'bg-violet-500 text-zinc-950' : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    <LayoutGrid className="w-3 h-3" />
                    <span>Tutte</span>
                  </button>
                </div>
              </div>
            </div>

            {/* MODE 1 (Focus): Single Active Set Hero Card */}
            {viewMode === 'focus' && (() => {
              const activeSetIdx = Math.min(Math.max(0, sLog.sets.length - 1), Math.max(0, standaloneActiveSet[sIdx] ?? 0));
              const activeSet = sLog.sets[activeSetIdx] || sLog.sets[0];
              if (!activeSet) return null;

              return (
                <div className="space-y-2.5 w-full">
                  {/* Compact Series Stepper Pills */}
                  <div className="flex items-center gap-1 overflow-x-auto pb-0.5 scrollbar-none">
                    {sLog.sets.map((st, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setStandaloneActiveSet(curr => ({ ...curr, [sIdx]: idx }))}
                        className={`py-1.5 px-3 rounded-xl border text-[11px] font-bold flex items-center gap-1 shrink-0 transition-all ${
                          idx === activeSetIdx
                            ? 'bg-zinc-800 border-violet-400 text-white ring-1 ring-violet-500/40'
                            : st.completed
                            ? 'bg-emerald-950/30 border-emerald-500/40 text-emerald-300'
                            : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:border-zinc-700'
                        }`}
                      >
                        {st.completed && <Check className="w-3 h-3 text-emerald-400 stroke-[3]" />}
                        <span>S{st.setNumber}</span>
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => handleAddStandaloneSet(sIdx)}
                      className="py-1.5 px-2.5 rounded-xl border border-dashed border-violet-500/50 bg-violet-500/10 hover:bg-violet-500/20 text-violet-300 text-[11px] font-bold flex items-center gap-1 shrink-0"
                    >
                      <Plus className="w-3 h-3 stroke-[3]" />
                      <span>Serie</span>
                    </button>
                  </div>

                  {/* Hero Active Set Card */}
                  <div
                    className={`p-3.5 rounded-3xl border shadow-xl space-y-3 w-full box-border ${
                      activeSet.completed
                        ? 'bg-emerald-950/20 border-emerald-500/50'
                        : 'bg-zinc-900/95 border-zinc-800'
                    }`}
                  >
                    <div className="flex items-center justify-between pb-2 border-b border-zinc-800/80">
                      <span className="text-xs font-black text-violet-400 uppercase tracking-wider">
                        Serie {activeSet.setNumber} di {sLog.sets.length}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {sLog.sets.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveStandaloneSet(sIdx, activeSetIdx)}
                            className="p-1 text-zinc-500 hover:text-red-400 rounded-lg hover:bg-zinc-800"
                            title={`Elimina Serie ${activeSet.setNumber}`}
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            startRestTimer(
                              sLog.isFondamentale ? 120 : 90,
                              `Recupero ${sLog.variantName}`,
                              activeSetIdx + 1 < sLog.sets.length
                                ? `Serie ${activeSetIdx + 2} • ${sLog.variantName}`
                                : undefined
                            )
                          }
                          className="text-[11px] font-bold text-zinc-300 hover:text-emerald-400 bg-zinc-800 px-2.5 py-1 rounded-lg border border-zinc-700 flex items-center gap-1"
                        >
                          <Timer className="w-3 h-3 text-emerald-400" />
                          <span>Riposo</span>
                        </button>
                      </div>
                    </div>

                    {/* Oversized Weight & Reps Controls */}
                    <div className="flex items-center justify-between gap-2 w-full">
                      <div className="flex items-center bg-zinc-950 rounded-xl border border-zinc-700/80 p-0.5 shadow-inner flex-1 justify-between">
                        <button
                          type="button"
                          onClick={() => handleWeightChange(sIdx, activeSetIdx, -stepKg)}
                          className="w-9 h-10 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 flex items-center justify-center active:scale-90"
                          aria-label="Diminuisci peso"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setDirectWeightModal({
                              exerciseIdx: sIdx,
                              setIdx: activeSetIdx,
                              currentWeight: activeSet.actualWeight,
                              exerciseName: sLog.variantName,
                              isStandalone: true
                            });
                            setDirectWeightValue(activeSet.actualWeight);
                            setPropagateToAllSets(true);
                          }}
                          className="text-center px-1.5 py-1 hover:bg-zinc-800 rounded"
                        >
                          <span className="text-base font-black font-mono text-white">
                            {activeSet.actualWeight}
                          </span>
                          <span className="text-[10px] text-zinc-400 ml-0.5">kg</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleWeightChange(sIdx, activeSetIdx, +stepKg)}
                          className="w-9 h-10 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 flex items-center justify-center active:scale-90"
                          aria-label="Aumenta peso"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div className="flex items-center bg-zinc-950 rounded-xl border border-zinc-700/80 p-0.5 shadow-inner flex-1 justify-between">
                        <button
                          type="button"
                          onClick={() => handleRepsChange(sIdx, activeSetIdx, -1)}
                          className="w-9 h-10 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 flex items-center justify-center active:scale-90"
                          aria-label="Diminuisci ripetizioni"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setDirectRepsModal({
                              exerciseIdx: sIdx,
                              setIdx: activeSetIdx,
                              currentReps: activeSet.actualReps,
                              exerciseName: sLog.variantName
                            });
                            setDirectRepsValue(activeSet.actualReps);
                            setPropagateRepsToAllSets(true);
                          }}
                          className="text-center px-1.5 py-1 hover:bg-zinc-800 rounded"
                        >
                          <span className="text-base font-black font-mono text-white">
                            {activeSet.actualReps}
                          </span>
                          <span className="text-[10px] text-zinc-400 ml-0.5">r</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleRepsChange(sIdx, activeSetIdx, +1)}
                          className="w-9 h-10 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 flex items-center justify-center active:scale-90"
                          aria-label="Aumenta ripetizioni"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Big Complete Set & Rest CTA */}
                    <button
                      type="button"
                      onClick={() => toggleStandaloneSetCompleted(sIdx, activeSetIdx)}
                      className={`w-full py-3 rounded-2xl font-black text-xs uppercase tracking-wider flex items-center justify-center gap-2 transition-all active:scale-98 ${
                        activeSet.completed
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                          : 'bg-violet-500 hover:bg-violet-400 text-zinc-950 shadow-lg shadow-violet-500/20'
                      }`}
                    >
                      <CheckCircle2 className="w-4 h-4 stroke-[2.5]" />
                      <span>
                        {activeSet.completed
                          ? `Serie ${activeSet.setNumber} Completata (Tocca per riaprire)`
                          : `Completa Serie ${activeSet.setNumber} & Avvia Riposo`}
                      </span>
                    </button>
                  </div>

                  {/* Quick Add Next Set Button */}
                  <button
                    type="button"
                    onClick={() => handleAddStandaloneSet(sIdx)}
                    className="w-full py-2.5 bg-violet-500/15 hover:bg-violet-500/25 border border-dashed border-violet-500/50 rounded-2xl text-xs font-black text-violet-300 hover:text-white flex items-center justify-center gap-1.5 transition-all"
                  >
                    <Plus className="w-4 h-4 stroke-[3]" />
                    <span>Aggiungi Serie (Serie {sLog.sets.length + 1})</span>
                  </button>
                </div>
              );
            })()}

            {/* MODE 2 (Tutte): Full Dynamic Sets List */}
            {viewMode === 'matrix' && (
              <div className="space-y-2 w-full">
                {sLog.sets.map((set, setIdx) => (
                  <div
                    key={setIdx}
                    className={`p-2.5 sm:p-3 rounded-2xl border transition-all w-full box-border ${
                      set.completed
                        ? 'bg-emerald-950/20 border-emerald-500/50'
                        : 'bg-zinc-900/90 border-zinc-800 hover:border-zinc-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`px-2 py-0.5 rounded-lg text-[10px] font-black uppercase ${
                            set.completed
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                              : 'bg-violet-500/20 text-violet-300 border border-violet-500/30'
                          }`}
                        >
                          Serie {set.setNumber}
                        </span>
                        {set.completed && (
                          <span className="text-[10px] font-bold text-emerald-400 flex items-center gap-0.5">
                            <Check className="w-3 h-3 stroke-[3]" /> Completata
                          </span>
                        )}
                      </div>

                      {sLog.sets.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleRemoveStandaloneSet(sIdx, setIdx)}
                          className="p-1 text-zinc-500 hover:text-red-400 rounded-lg hover:bg-zinc-800 transition-colors"
                          title={`Elimina Serie ${set.setNumber}`}
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    {/* Responsive Row: Weight + Reps + Done */}
                    <div className="flex items-center justify-between gap-1 sm:gap-2 w-full max-w-full">
                      {/* Weight Controller */}
                      <div className="flex items-center bg-zinc-950 rounded-xl border border-zinc-700/80 p-0.5 shadow-inner shrink-0">
                        <button
                          type="button"
                          onClick={() => handleWeightChange(sIdx, setIdx, -stepKg)}
                          className="w-7 h-7 xs:w-8 xs:h-8 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs font-bold text-zinc-200 flex items-center justify-center active:scale-90"
                          aria-label="Diminuisci peso"
                        >
                          <Minus className="w-3 h-3" />
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setDirectWeightModal({
                              exerciseIdx: sIdx,
                              setIdx,
                              currentWeight: set.actualWeight,
                              exerciseName: sLog.variantName,
                              isStandalone: true
                            });
                            setDirectWeightValue(set.actualWeight);
                            setPropagateToAllSets(true);
                          }}
                          className="text-center px-1 xs:px-1.5 py-0.5 hover:bg-zinc-800 rounded min-w-[44px] xs:min-w-[50px]"
                          title="Tocca per inserire carico esatto"
                        >
                          <span className="text-xs xs:text-sm font-black font-mono text-white">
                            {set.actualWeight}
                          </span>
                          <span className="text-[9px] text-zinc-400 ml-0.5">kg</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleWeightChange(sIdx, setIdx, +stepKg)}
                          className="w-7 h-7 xs:w-8 xs:h-8 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs font-bold text-zinc-200 flex items-center justify-center active:scale-90"
                          aria-label="Aumenta peso"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>

                      {/* Reps Controller (tappable for exact reps entry!) */}
                      <div className="flex items-center bg-zinc-950 rounded-xl border border-zinc-700/80 p-0.5 shadow-inner shrink-0">
                        <button
                          type="button"
                          onClick={() => handleRepsChange(sIdx, setIdx, -1)}
                          className="w-7 h-7 xs:w-8 xs:h-8 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs font-bold text-zinc-200 flex items-center justify-center active:scale-90"
                          aria-label="Diminuisci ripetizioni"
                        >
                          <Minus className="w-3 h-3" />
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setDirectRepsModal({
                              exerciseIdx: sIdx,
                              setIdx,
                              currentReps: set.actualReps,
                              exerciseName: sLog.variantName
                            });
                            setDirectRepsValue(set.actualReps);
                            setPropagateRepsToAllSets(true);
                          }}
                          className="text-center px-1 py-0.5 hover:bg-zinc-800 rounded min-w-[34px] xs:min-w-[38px]"
                          title="Tocca per inserire numero ripetizioni esatto"
                        >
                          <span className="text-xs xs:text-sm font-black font-mono text-white">
                            {set.actualReps}
                          </span>
                          <span className="text-[9px] text-zinc-400 ml-0.5">r</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleRepsChange(sIdx, setIdx, +1)}
                          className="w-7 h-7 xs:w-8 xs:h-8 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs font-bold text-zinc-200 flex items-center justify-center active:scale-90"
                          aria-label="Aumenta ripetizioni"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>

                      {/* Complete Set Button */}
                      <button
                        type="button"
                        onClick={() => toggleStandaloneSetCompleted(sIdx, setIdx)}
                        className={`h-8 xs:h-9 px-2.5 xs:px-3 rounded-xl font-black text-xs flex items-center gap-1 transition-all active:scale-95 shrink-0 ${
                          set.completed
                            ? 'bg-emerald-500 text-zinc-950 shadow-md shadow-emerald-500/20 ring-2 ring-emerald-400'
                            : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700 hover:text-white border border-zinc-700'
                        }`}
                      >
                        <Check className="w-3.5 h-3.5 stroke-[3]" />
                        <span className="text-[11px]">{set.completed ? 'Fatto' : 'Fatto?'}</span>
                      </button>
                    </div>
                  </div>
                ))}

                {/* Prominent Live Add Set Button */}
                <button
                  type="button"
                  onClick={() => handleAddStandaloneSet(sIdx)}
                  className="w-full py-2.5 bg-violet-500/15 hover:bg-violet-500/25 border border-dashed border-violet-500/50 rounded-2xl text-xs font-black text-violet-300 hover:text-white flex items-center justify-center gap-1.5 transition-all active:scale-98"
                >
                  <Plus className="w-4 h-4 stroke-[3]" />
                  <span>Aggiungi Serie (Serie {sLog.sets.length + 1})</span>
                </button>
              </div>
            )}

            {allDone && (
              <div className="p-3 bg-gradient-to-r from-violet-500/20 to-emerald-500/15 border border-emerald-500/40 rounded-2xl flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-black text-emerald-300 flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span className="truncate">Esercizio completato!</span>
                  </div>
                  <p className="text-[10px] text-zinc-300 mt-0.5">
                    {doneCount} serie salvate • Puoi aggiungere un'altra serie o passare oltre.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={openAddStandaloneModal}
                  className="px-2.5 py-1.5 bg-violet-500 hover:bg-violet-400 text-zinc-950 font-black text-[11px] rounded-xl shrink-0 flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5 stroke-[3]" />
                  <span>Altro</span>
                </button>
              </div>
            )}

            {/* Standalone Navigation Footer */}
            {(() => {
              const currentStandalonePos = standaloneItems.findIndex(i => i.logIndex === sIdx);
              const prevStandalone = currentStandalonePos > 0 ? standaloneItems[currentStandalonePos - 1] : null;
              const nextStandalone = currentStandalonePos !== -1 && currentStandalonePos + 1 < standaloneItems.length
                ? standaloneItems[currentStandalonePos + 1]
                : null;

              return (
                <div className="flex items-center justify-between gap-2 pt-1 w-full">
                  {prevStandalone ? (
                    <button
                      type="button"
                      onClick={() => setActiveTab(`single-${prevStandalone.logIndex}`)}
                      className="py-2 px-3 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 rounded-xl text-xs font-bold text-zinc-300 flex items-center gap-1 shrink-0 max-w-[140px]"
                    >
                      <ChevronLeft className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{prevStandalone.log.variantName}</span>
                    </button>
                  ) : pairGroups.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => setActiveTab(`pair-${pairGroups.length - 1}`)}
                      className="py-2 px-3 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 rounded-xl text-xs font-bold text-zinc-300 flex items-center gap-1 shrink-0"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                      <span>Coppia {pairGroups[pairGroups.length - 1].pairCode}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={openAddStandaloneModal}
                      className="py-2 px-3 bg-violet-500/15 hover:bg-violet-500/25 border border-violet-500/40 rounded-xl text-xs font-bold text-violet-300 flex items-center gap-1 shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                      <span>Altro Singolo</span>
                    </button>
                  )}

                  {nextStandalone ? (
                    <button
                      type="button"
                      onClick={() => setActiveTab(`single-${nextStandalone.logIndex}`)}
                      className="py-2 px-3 bg-violet-500/20 hover:bg-violet-500/30 border border-violet-500/40 rounded-xl text-xs font-bold text-violet-200 flex items-center gap-1 shrink-0 max-w-[160px]"
                    >
                      <span className="truncate">{nextStandalone.log.variantName}</span>
                      <ChevronRight className="w-3.5 h-3.5 shrink-0" />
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
                      onClick={openAddStandaloneModal}
                      className="py-2 px-3 bg-violet-500/15 hover:bg-violet-500/25 border border-violet-500/40 rounded-xl text-xs font-bold text-violet-300 flex items-center gap-1 shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                      <span>Altro Singolo</span>
                    </button>
                  )}
                </div>
              );
            })()}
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
                updateActiveSession(prev => ({
                  ...prev,
                  metconLog: prev.metconLog ? updater(prev.metconLog) : undefined
                }))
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
                onClick={() => {
                  updateActiveSession(prev => ({
                    ...prev,
                    metconLog: {
                      title: "AMRAP 10' Funzionale",
                      type: 'amrap',
                      timeCapSec: 600,
                      roundsCompleted: 0,
                      partialReps: 0,
                      elapsedTimeSec: 0,
                      sensations: '',
                      movements: [
                        { name: 'Thruster con bilanciere', repsOrDist: '10 reps', weightKg: 30 },
                        { name: 'Air bike', repsOrDist: '12 cal', caloriesKcal: 12 },
                        { name: 'Plank', repsOrDist: '40 sec' }
                      ]
                    }
                  }));
                  setShowMetconModal(true);
                }}
                className="py-2.5 px-4 bg-orange-500 hover:bg-orange-400 text-zinc-950 font-black text-xs rounded-xl inline-flex items-center gap-1.5 shadow-lg shadow-orange-500/20"
              >
                <Plus className="w-4 h-4" />
                Crea o Configura Metcon
              </button>
            </div>
          )}

          {/* Quick jump to pairs or standalone */}
          <div className="flex justify-between items-center pt-2">
            {pairGroups.length > 0 ? (
              <button
                type="button"
                onClick={() => setActiveTab(`pair-${pairGroups.length - 1}`)}
                className="py-2 px-3 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 rounded-xl text-xs font-bold text-zinc-300 flex items-center gap-1"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Torna alle Super Serie</span>
              </button>
            ) : standaloneItems.length > 0 ? (
              <button
                type="button"
                onClick={() => setActiveTab(`single-${standaloneItems[0].logIndex}`)}
                className="py-2 px-3 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 rounded-xl text-xs font-bold text-violet-300 flex items-center gap-1"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Esercizi Singoli</span>
              </button>
            ) : <div />}
            <button
              type="button"
              onClick={() => setActiveTab('cardio')}
              className="py-2 px-3 bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-500/40 rounded-xl text-xs font-bold text-cyan-300 flex items-center gap-1"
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
        <div className="space-y-3 animate-in fade-in duration-150 w-full">
          {activeSession.cardioLog ? (
            <div className="bg-cyan-950/20 border border-cyan-500/30 rounded-3xl p-4 shadow-xl space-y-3 w-full">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="p-2 rounded-xl bg-cyan-500/20 text-cyan-400 shrink-0">
                    <Activity className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-cyan-400">
                      Cardio Aerobico
                    </span>
                    <h3 className="text-xs sm:text-sm font-bold text-white capitalize truncate">
                      {activeSession.cardioLog.equipment === 'vogatore' ? 'Vogatore Concept2' :
                       activeSession.cardioLog.equipment === 'air_bike' ? 'Air bike Echo' :
                       activeSession.cardioLog.equipment === 'skierg' ? 'SkiErg Concept2' : 'Tapis roulant'}
                    </h3>
                  </div>
                </div>

                <select
                  value={activeSession.cardioLog.equipment}
                  onChange={e =>
                    updateActiveSession(prev => ({
                      ...prev,
                      cardioLog: prev.cardioLog
                        ? { ...prev.cardioLog, equipment: e.target.value as any }
                        : undefined
                    }))
                  }
                  className="bg-zinc-800 border border-zinc-700 text-zinc-200 text-xs rounded-xl px-2 py-1.5 focus:outline-none focus:border-cyan-500 shrink-0"
                >
                  <option value="vogatore">🚣 Vogatore</option>
                  <option value="air_bike">🚴 Air bike</option>
                  <option value="skierg">⛷️ SkiErg</option>
                  <option value="tapis_roulant">🏃 Tapis</option>
                </select>
              </div>

              {/* 3 Cardio Metrics */}
              <div className="grid grid-cols-3 gap-2">
                <div className="bg-zinc-800/60 border border-zinc-700/60 rounded-2xl p-2 text-center min-w-0">
                  <label className="block text-[9px] font-bold text-zinc-400 uppercase mb-0.5 truncate">
                    Tempo (min)
                  </label>
                  <EditableNumberInput
                    min={0}
                    max={300}
                    allowEmptyZero={true}
                    placeholder="0"
                    value={activeSession.cardioLog.durationMin || 0}
                    onChange={val =>
                      updateActiveSession(prev => ({
                        ...prev,
                        cardioLog: prev.cardioLog
                          ? { ...prev.cardioLog, durationMin: val }
                          : undefined
                      }))
                    }
                    ariaLabel="Tempo cardio in minuti"
                    className="w-full bg-zinc-900 border border-zinc-700 rounded-xl py-1 text-center font-mono font-bold text-sm text-cyan-300 focus:outline-none focus:border-cyan-500"
                  />
                </div>

                <div className="bg-zinc-800/60 border border-zinc-700/60 rounded-2xl p-2 text-center min-w-0">
                  <label className="block text-[9px] font-bold text-zinc-400 uppercase mb-0.5 truncate">
                    Calorie (kcal)
                  </label>
                  <EditableNumberInput
                    min={0}
                    max={3000}
                    allowEmptyZero={true}
                    placeholder="0"
                    value={activeSession.cardioLog.caloriesKcal || 0}
                    onChange={val =>
                      updateActiveSession(prev => ({
                        ...prev,
                        cardioLog: prev.cardioLog
                          ? { ...prev.cardioLog, caloriesKcal: val }
                          : undefined
                      }))
                    }
                    ariaLabel="Calorie cardio"
                    className="w-full bg-zinc-900 border border-zinc-700 rounded-xl py-1 text-center font-mono font-bold text-sm text-amber-300 focus:outline-none focus:border-amber-500"
                  />
                </div>

                <div className="bg-zinc-800/60 border border-zinc-700/60 rounded-2xl p-2 text-center min-w-0">
                  <label className="block text-[9px] font-bold text-zinc-400 uppercase mb-0.5 truncate">
                    Metri
                  </label>
                  <EditableNumberInput
                    min={0}
                    max={50000}
                    allowEmptyZero={true}
                    placeholder="0"
                    value={activeSession.cardioLog.distanceMeters || 0}
                    onChange={val =>
                      updateActiveSession(prev => ({
                        ...prev,
                        cardioLog: prev.cardioLog
                          ? { ...prev.cardioLog, distanceMeters: val }
                          : undefined
                      }))
                    }
                    ariaLabel="Distanza cardio in metri"
                    className="w-full bg-zinc-900 border border-zinc-700 rounded-xl py-1 text-center font-mono font-bold text-sm text-emerald-300 focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              <div>
                <input
                  type="text"
                  placeholder="Passo medio / sensazioni cardio..."
                  value={activeSession.cardioLog.sensations || ''}
                  onChange={e =>
                    updateActiveSession(prev => ({
                      ...prev,
                      cardioLog: prev.cardioLog ? { ...prev.cardioLog, sensations: e.target.value } : undefined
                    }))
                  }
                  className="w-full bg-zinc-800 border border-zinc-700 rounded-xl px-3 py-1.5 text-xs text-white"
                />
              </div>
            </div>
          ) : (
            <div className="bg-zinc-900 border border-zinc-800 rounded-3xl p-5 text-center space-y-3 w-full">
              <div className="w-12 h-12 rounded-2xl bg-cyan-500/20 text-cyan-400 flex items-center justify-center mx-auto">
                <Activity className="w-6 h-6" />
              </div>
              <h3 className="text-base font-bold text-white">Nessuna sessione cardio impostata</h3>
              <button
                type="button"
                onClick={() =>
                  updateActiveSession(prev => ({
                    ...prev,
                    cardioLog: {
                      equipment: 'air_bike',
                      durationMin: 20,
                      caloriesKcal: 200,
                      distanceMeters: 5000,
                      sensations: ''
                    }
                  }))
                }
                className="py-2.5 px-4 bg-cyan-500 hover:bg-cyan-400 text-zinc-950 font-black text-xs rounded-xl inline-flex items-center gap-1.5 shadow-lg shadow-cyan-500/20"
              >
                <Plus className="w-4 h-4" />
                Aggiungi Sessione Cardio
              </button>
            </div>
          )}
        </div>
      )}

      {/* Direct Always-Visible Thumb-Zone Action: Add Single Exercise Outside Super Sets */}
      <div className="mt-3 w-full">
        <button
          type="button"
          onClick={openAddStandaloneModal}
          className="w-full min-h-[44px] py-2.5 px-4 bg-violet-500/15 hover:bg-violet-500/25 active:scale-[0.99] border border-violet-500/40 rounded-2xl text-xs font-black text-violet-200 flex items-center justify-center gap-2 transition-all"
        >
          <Plus className="w-4 h-4 text-violet-400 stroke-[3]" />
          <span>Aggiungi Esercizio Singolo (Fuori Super Serie)</span>
        </button>
      </div>

      {/* Collapsible Secondary Drawer: Riepilogo Giri, Note Seduta & Azioni Extra (Zero Focus Clutter) */}
      <div className="mt-2.5 w-full">
        <button
          type="button"
          onClick={() => setShowSecondaryDetails(v => !v)}
          className="w-full py-2 px-3 bg-zinc-900/70 hover:bg-zinc-900 border border-zinc-800 rounded-2xl text-[11px] font-bold text-zinc-400 hover:text-zinc-200 flex items-center justify-between transition-colors"
        >
          <span>Riepilogo giri, note seduta e opzioni</span>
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
                placeholder="Fatica, RPE generale, sensazioni muscolari..."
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
                  <span>+ Esercizio Singolo</span>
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
                onClick={() => setShowFinishConfirm(true)}
                className="w-full py-3 bg-emerald-500 hover:bg-emerald-400 active:scale-98 text-zinc-950 font-black text-xs tracking-wide rounded-xl shadow-lg shadow-emerald-500/20 flex items-center justify-center gap-1.5 transition-all"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>Termina & Salva Allenamento</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Variant Selector Modal (Swap or Add Standalone) */}
      <VariantSelectorModal
        isOpen={selectedVariantModal.isOpen}
        currentVariantId={selectedVariantModal.currentVariantId}
        pattern={selectedVariantModal.pattern}
        mode={selectedVariantModal.mode}
        onClose={() =>
          setSelectedVariantModal({ isOpen: false, exerciseIndex: -1, currentVariantId: '', pattern: '', mode: 'swap' })
        }
        onSelect={handleSelectVariantFromModal}
      />

      {/* Custom Metcon Creator Modal */}
      <MetconCustomizerModal
        isOpen={showMetconModal}
        currentMetcon={activeSession.metconLog}
        onClose={() => setShowMetconModal(false)}
        onApply={handleApplyCustomMetcon}
      />

      {/* Finish Confirmation Modal */}
      {showFinishConfirm && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-zinc-900 border border-zinc-800 rounded-3xl p-5 w-full max-w-sm text-center shadow-2xl">
            <div className="w-12 h-12 rounded-2xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center mx-auto mb-2.5">
              <CheckCircle2 className="w-7 h-7" />
            </div>
            <h3 className="text-base font-bold text-white mb-1">
              Ottimo lavoro!
            </h3>
            <p className="text-xs text-zinc-400 mb-4">
              Completate {completedSets} serie su {totalSets} in {formatSecs(workoutDurationSec)}.
              <br />
              <span className="text-emerald-400 font-semibold">
                Riposo effettivo: {formatSecs(totalActualRestSec)}
              </span>.
              <br />
              Tutti i carichi, PR, parametri cardio e metcon verranno salvati nello storico e nelle statistiche.
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setShowFinishConfirm(false)}
                className="flex-1 py-2.5 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 rounded-xl text-xs font-bold"
              >
                Continua
              </button>
              <button
                type="button"
                onClick={() => {
                  finishWorkout(getHrSessionData());
                  setShowFinishConfirm(false);
                }}
                className="flex-1 py-2.5 bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-black text-xs rounded-xl shadow-lg shadow-emerald-500/20"
              >
                Conferma e Salva
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Discard Confirmation Modal */}
      {showDiscardConfirm && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-zinc-900 border border-zinc-800 rounded-3xl p-5 w-full max-w-sm text-center shadow-2xl">
            <div className="w-12 h-12 rounded-2xl bg-red-500/20 text-red-400 flex items-center justify-center mx-auto mb-2.5">
              <RotateCcw className="w-6 h-6" />
            </div>
            <h3 className="text-base font-bold text-white mb-1">
              Abbandonare l'allenamento?
            </h3>
            <p className="text-xs text-zinc-400 mb-4">
              I dati registrati in questa sessione andranno persi. Sei sicuro?
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setShowDiscardConfirm(false)}
                className="flex-1 py-2.5 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 rounded-xl text-xs font-bold"
              >
                Annulla
              </button>
              <button
                type="button"
                onClick={() => {
                  discardActiveWorkout();
                  resetHrSessionData();
                  setShowDiscardConfirm(false);
                }}
                className="flex-1 py-2.5 bg-red-500 hover:bg-red-400 text-white font-bold text-xs rounded-xl shadow-lg shadow-red-500/20"
              >
                Abbandona
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Direct Weight Input Modal */}
      {directWeightModal && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in duration-150">
          <form
            onSubmit={e => {
              e.preventDefault();
              handleConfirmDirectWeight(
                directWeightModal.exerciseIdx,
                directWeightModal.setIdx,
                directWeightValue,
                propagateToAllSets
              );
              setDirectWeightModal(null);
            }}
            className="bg-zinc-900 border border-zinc-800 rounded-3xl p-5 w-full max-w-sm shadow-2xl space-y-3.5"
          >
            <div>
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-400">
                  Modifica Carico {directWeightModal.isStandalone ? 'Serie' : 'Giro'} {directWeightModal.setIdx + 1}
                </span>
                <button
                  type="button"
                  onClick={() => setDirectWeightModal(null)}
                  className="p-1 rounded-lg text-zinc-500 hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <h3 className="text-base font-bold text-white mt-0.5 truncate">
                {directWeightModal.exerciseName}
              </h3>
            </div>

            <div className="bg-zinc-950 p-3 rounded-2xl border border-zinc-800 text-center">
              <label className="block text-[11px] text-zinc-400 mb-1">
                Inserisci carico esatto (kg)
              </label>
              <div className="flex items-center justify-center gap-2">
                <EditableNumberInput
                  min={0}
                  max={500}
                  allowDecimal={true}
                  allowEmptyZero={true}
                  autoFocus={true}
                  value={directWeightValue}
                  onChange={val => setDirectWeightValue(val)}
                  ariaLabel="Carico esatto in kg"
                  className="bg-zinc-900 border border-zinc-700 rounded-xl px-4 py-2 text-2xl font-mono font-black text-center text-white w-36 focus:outline-none focus:border-emerald-500"
                />
                <span className="text-base font-bold text-zinc-400">kg</span>
              </div>

              {/* Quick increment / decrement pills */}
              <div className="flex justify-center gap-1.5 mt-3 flex-wrap">
                {[-10, -5, -2.5, +2.5, +5, +10].map(delta => (
                  <button
                    key={delta}
                    type="button"
                    onClick={() => {
                      const next = Math.max(0, Math.round((directWeightValue + delta) * 10) / 10);
                      setDirectWeightValue(next);
                    }}
                    className="px-2 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-[11px] font-mono font-bold text-zinc-300 border border-zinc-700/60"
                  >
                    {delta > 0 ? `+${delta}` : delta}
                  </button>
                ))}
              </div>
            </div>

            {/* Propagate checkbox */}
            <label className="flex items-center gap-2 cursor-pointer p-2 bg-zinc-950/60 rounded-xl border border-zinc-800 text-xs text-zinc-300">
              <input
                type="checkbox"
                checked={propagateToAllSets}
                onChange={e => setPropagateToAllSets(e.target.checked)}
                className="w-4 h-4 rounded text-emerald-500 bg-zinc-800 border-zinc-700 focus:ring-0"
              />
              <span>Applica anche a tutte le serie successive non completate</span>
            </label>

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setDirectWeightModal(null)}
                className="flex-1 py-2.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-300 font-bold text-xs"
              >
                Annulla
              </button>
              <button
                type="submit"
                className="flex-1 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-black text-xs flex items-center justify-center gap-1.5 shadow-lg shadow-emerald-500/20"
              >
                <Check className="w-4 h-4 stroke-[3]" />
                Conferma Carico
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Direct Reps Input Modal */}
      {directRepsModal && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in duration-150">
          <form
            onSubmit={e => {
              e.preventDefault();
              handleConfirmDirectReps(
                directRepsModal.exerciseIdx,
                directRepsModal.setIdx,
                directRepsValue,
                propagateRepsToAllSets
              );
              setDirectRepsModal(null);
            }}
            className="bg-zinc-900 border border-zinc-800 rounded-3xl p-5 w-full max-w-sm shadow-2xl space-y-3.5"
          >
            <div>
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold uppercase tracking-wider text-violet-400">
                  Modifica Ripetizioni Serie {directRepsModal.setIdx + 1}
                </span>
                <button
                  type="button"
                  onClick={() => setDirectRepsModal(null)}
                  className="p-1 rounded-lg text-zinc-500 hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <h3 className="text-base font-bold text-white mt-0.5 truncate">
                {directRepsModal.exerciseName}
              </h3>
            </div>

            <div className="bg-zinc-950 p-3 rounded-2xl border border-zinc-800 text-center">
              <label className="block text-[11px] text-zinc-400 mb-1">
                Inserisci numero ripetizioni
              </label>
              <div className="flex items-center justify-center gap-2">
                <EditableNumberInput
                  min={0}
                  max={200}
                  allowEmptyZero={true}
                  autoFocus={true}
                  value={directRepsValue}
                  onChange={val => setDirectRepsValue(val)}
                  ariaLabel="Numero ripetizioni esatto"
                  className="bg-zinc-900 border border-zinc-700 rounded-xl px-4 py-2 text-2xl font-mono font-black text-center text-white w-36 focus:outline-none focus:border-violet-500"
                />
                <span className="text-base font-bold text-zinc-400">reps</span>
              </div>

              <div className="flex justify-center gap-1.5 mt-3 flex-wrap">
                {[5, 8, 10, 12, 15, 20].map(preset => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setDirectRepsValue(preset)}
                    className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-[11px] font-mono font-bold text-zinc-300 border border-zinc-700/60"
                  >
                    {preset}r
                  </button>
                ))}
              </div>
            </div>

            <label className="flex items-center gap-2 cursor-pointer p-2 bg-zinc-950/60 rounded-xl border border-zinc-800 text-xs text-zinc-300">
              <input
                type="checkbox"
                checked={propagateRepsToAllSets}
                onChange={e => setPropagateRepsToAllSets(e.target.checked)}
                className="w-4 h-4 rounded text-violet-500 bg-zinc-800 border-zinc-700 focus:ring-0"
              />
              <span>Applica anche alle serie successive non completate</span>
            </label>

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setDirectRepsModal(null)}
                className="flex-1 py-2.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-300 font-bold text-xs"
              >
                Annulla
              </button>
              <button
                type="submit"
                className="flex-1 py-2.5 rounded-xl bg-violet-500 hover:bg-violet-400 text-zinc-950 font-black text-xs flex items-center justify-center gap-1.5 shadow-lg shadow-violet-500/20"
              >
                <Check className="w-4 h-4 stroke-[3]" />
                Conferma
              </button>
            </div>
          </form>
        </div>
      )}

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
    </div>
  );
};
