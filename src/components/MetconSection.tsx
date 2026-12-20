import React, { useState, useEffect, useRef } from 'react';
import { MetconResultLog } from '../types/workout';
import {
  Play,
  Pause,
  RotateCcw,
  Flame,
  CheckCircle2,
  SlidersHorizontal,
  Plus,
  Minus,
  Check,
  FastForward,
  AlertTriangle
} from 'lucide-react';
import { playShortBeep, playTimerFinishBeep } from '../utils/audio';
import {
  getEffectiveMetconTimeCapSec,
  hasMetconExecutionProgress,
  resolveMetconElapsedSec
} from '../utils/calorieCalculator';
import {
  AMRAP_DEFAULT_DURATION_SEC,
  ROUNDS_CAP_DEFAULT_WINDOW_SEC,
  formatEmomDurationLabel,
  formatMetconMovementMeta,
  getEmomIntervalSnapshot,
  resolveEmomTimingForRuntime,
  resolveTabataTimingForRuntime,
  tryComputeTabataSnapshot
} from '../utils/metconTiming';

interface MetconSectionProps {
  metconLog: MetconResultLog;
  onUpdate: (updater: (prev: MetconResultLog) => MetconResultLog) => void;
  onOpenCustomizer: () => void;
}

export const MetconSection: React.FC<MetconSectionProps> = ({
  metconLog,
  onUpdate,
  onOpenCustomizer
}) => {
  const isRunning = Boolean(metconLog.activeTimerStartedAt);
  const [tickNow, setTickNow] = useState(() => Date.now());
  const [confirmReset, setConfirmReset] = useState(false);

  const movements = Array.isArray(metconLog.movements) ? metconLog.movements : [];
  const exerciseCount = movements.length;
  const targetRounds =
    typeof metconLog.targetRounds === 'number' && Number.isFinite(metconLog.targetRounds)
      ? metconLog.targetRounds
      : 3;
  const effectiveCapSec = getEffectiveMetconTimeCapSec(metconLog);
  const amrapCapSec = effectiveCapSec ?? AMRAP_DEFAULT_DURATION_SEC;
  const roundsCapSec = effectiveCapSec ?? ROUNDS_CAP_DEFAULT_WINDOW_SEC;
  const emomTimingResult =
    metconLog.type === 'emom' ? resolveEmomTimingForRuntime(metconLog) : null;
  const emomTiming = emomTimingResult?.ok ? emomTimingResult.value : null;
  const emomTimingError =
    emomTimingResult && !emomTimingResult.ok ? emomTimingResult.error : null;
  const intervalSec = emomTiming ? emomTiming.intervalSec : 60;
  const totalEmomIntervals = emomTiming ? emomTiming.totalIntervals : 0;
  const totalEmomDurationSec = emomTiming ? emomTiming.totalDurationSec : 0;
  const effectiveEmomRounds = emomTiming ? emomTiming.targetRounds : targetRounds;
  const isAllMovementsEmom = emomTiming?.effectiveMode === 'all_movements';

  const tabataTimingResult =
    metconLog.type === 'tabata' ? resolveTabataTimingForRuntime(metconLog) : null;
  const tabataTiming = tabataTimingResult?.ok ? tabataTimingResult.value : null;
  const tabataTimingError =
    tabataTimingResult && !tabataTimingResult.ok ? tabataTimingResult.error : null;

  const elapsedSec = resolveMetconElapsedSec(metconLog, tickNow);
  const tabataSnapshot =
    metconLog.type === 'tabata' && tabataTiming
      ? tryComputeTabataSnapshot(metconLog, elapsedSec)
      : null;

  // Resync visual clock immediately whenever timer state changes (mount, resume, pause, reset)
  useEffect(() => {
    setTickNow(Date.now());
  }, [metconLog.activeTimerStartedAt, metconLog.elapsedTimeSec, metconLog.type]);

  // Pure local visual ticker when running (WorkoutContext handles background cap stop, audio cues & persistence without unmount pause)
  useEffect(() => {
    if (!isRunning) return;

    const syncClock = () => {
      setTickNow(Date.now());
    };

    syncClock();
    const interval = window.setInterval(syncClock, 250);

    const handleVisibilityOrFocus = () => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        syncClock();
      }
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('focus', handleVisibilityOrFocus);
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    }

    return () => {
      window.clearInterval(interval);
      if (typeof window !== 'undefined') {
        window.removeEventListener('focus', handleVisibilityOrFocus);
      }
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      }
    };
  }, [isRunning]);

  // Sync elapsed seconds to metconLog on discrete Start / Pause
  const toggleTimer = () => {
    const nowMs = Date.now();
    setTickNow(nowMs);
    setConfirmReset(false);

    if (isRunning) {
      onUpdate(prev => ({
        ...prev,
        elapsedTimeSec: resolveMetconElapsedSec(prev, nowMs),
        activeTimerStartedAt: undefined
      }));
    } else {
      if (metconLog.type === 'emom' && !emomTiming) {
        return;
      }
      if (metconLog.type === 'tabata' && !tabataTiming) {
        return;
      }
      const currentCap = effectiveCapSec;
      const alreadyAtCap =
        metconLog.type !== 'free' &&
        Boolean(currentCap && elapsedSec >= currentCap);
      if (alreadyAtCap) return;
      if (
        metconLog.type === 'for_time' &&
        (metconLog.finishedBeforeCap || metconLog.roundsCompleted >= targetRounds)
      ) {
        return;
      }

      onUpdate(prev => ({
        ...prev,
        activeTimerStartedAt: nowMs,
        executionStatus: 'started'
      }));
    }
  };

  const executeReset = () => {
    setConfirmReset(false);
    setTickNow(Date.now());
    onUpdate(prev => ({
      ...prev,
      elapsedTimeSec: 0,
      roundsCompleted: 0,
      partialReps: 0,
      finishedBeforeCap: false,
      activeTimerStartedAt: undefined,
      executionStatus: 'planned'
    }));
  };

  const hasExecutedWork =
    hasMetconExecutionProgress(metconLog, tickNow) ||
    metconLog.executionStatus === 'started' ||
    metconLog.executionStatus === 'completed';

  const resetTimer = () => {
    if (!hasExecutedWork) {
      executeReset();
      return;
    }
    setConfirmReset(v => !v);
  };

  const formatMinSec = (secs: number) => {
    const mins = Math.floor(secs / 60);
    const rem = secs % 60;
    return `${mins}:${rem < 10 ? '0' : ''}${rem}`;
  };

  // --- AMRAP Calculations ---
  const amrapRemainingSec = Math.max(0, amrapCapSec - elapsedSec);
  const isAmrapDone = elapsedSec >= amrapCapSec;

  // Quick set AMRAP Cap
  const setAmrapCapMinutes = (mins: number) => {
    onUpdate(prev => ({ ...prev, timeCapSec: mins * 60, finishedBeforeCap: false }));
  };

  // --- Rounds Cap Calculations ---
  const roundsCapRemainingSec = Math.max(0, roundsCapSec - elapsedSec);
  const isRoundsCapDone = elapsedSec >= roundsCapSec;

  // --- EMOM Calculations ---
  const emomSnapshot = emomTiming ? getEmomIntervalSnapshot(emomTiming, elapsedSec) : null;
  const currentEmomInterval = emomSnapshot ? emomSnapshot.currentInterval : 1;
  const secondsLeftInCurrentInterval = emomSnapshot
    ? emomSnapshot.secondsLeftInCurrentInterval
    : intervalSec;
  const currentEmomExerciseIdx = emomSnapshot ? emomSnapshot.currentExerciseIndex : 0;
  const currentEmomRound = emomSnapshot ? emomSnapshot.currentRotation : 1;
  const activeEmomMovement = !isAllMovementsEmom ? movements[currentEmomExerciseIdx] : undefined;
  const nextEmomMovement =
    !isAllMovementsEmom && exerciseCount > 0
      ? movements[(currentEmomExerciseIdx + 1) % exerciseCount]
      : undefined;
  const emomProgressPercent = emomSnapshot ? emomSnapshot.progressPct : 0;
  const isEmomFinished = emomSnapshot ? emomSnapshot.isFinished : elapsedSec >= totalEmomDurationSec;

  // Skip to next interval in EMOM
  const handleSkipToNextEmomInterval = () => {
    if (!emomTiming) return;
    const nowMs = Date.now();
    setTickNow(nowMs);
    const currentElapsed = resolveMetconElapsedSec(metconLog, nowMs);
    const currentIntervalIdx = Math.floor(currentElapsed / intervalSec);
    const nextIntervalStartSec = Math.min(
      totalEmomDurationSec,
      (currentIntervalIdx + 1) * intervalSec
    );
    const reachedEnd = nextIntervalStartSec >= totalEmomDurationSec;

    if (reachedEnd) {
      playTimerFinishBeep();
    } else {
      playShortBeep(880, 0.1);
    }

    onUpdate(prev => ({
      ...prev,
      elapsedTimeSec: nextIntervalStartSec,
      activeTimerStartedAt: reachedEnd
        ? undefined
        : prev.activeTimerStartedAt
        ? nowMs
        : undefined
    }));
  };

  // Set EMOM interval fraction (e.g. 30s, 45s, 60s, 90s, 120s)
  const setEmomIntervalFraction = (secs: number) => {
    onUpdate(prev => ({ ...prev, emomIntervalSec: secs }));
  };

  // Adjust EMOM Target Rounds (M rounds x N exercises)
  const adjustEmomRounds = (delta: number) => {
    const newRounds = Math.max(1, effectiveEmomRounds + delta);
    onUpdate(prev => ({ ...prev, targetRounds: newRounds }));
  };

  // --- For Time Calculations ---
  const isForTimeDone =
    metconLog.type === 'for_time' &&
    (Boolean(metconLog.finishedBeforeCap) || metconLog.roundsCompleted >= targetRounds);
  const isForTimeCapReached =
    metconLog.type === 'for_time' &&
    !isForTimeDone &&
    Boolean(effectiveCapSec && elapsedSec >= effectiveCapSec);

  const handleForTimeRoundComplete = () => {
    const nowMs = Date.now();
    setTickNow(nowMs);
    const nextRounds = metconLog.roundsCompleted + 1;
    const isDone = nextRounds >= targetRounds;

    if (isDone) {
      playTimerFinishBeep();
    } else {
      playShortBeep(880, 0.1);
    }

    onUpdate(prev => {
      const target = prev.targetRounds || 3;
      const resolvedElapsed = resolveMetconElapsedSec(prev, nowMs);
      const updatedRounds = prev.roundsCompleted + 1;
      const done = updatedRounds >= target;
      const cap = getEffectiveMetconTimeCapSec(prev);
      const finishedBefore = done && (!cap || resolvedElapsed < cap);
      return {
        ...prev,
        roundsCompleted: updatedRounds,
        finishedBeforeCap: finishedBefore,
        elapsedTimeSec: resolvedElapsed,
        activeTimerStartedAt: done
          ? undefined
          : prev.activeTimerStartedAt
          ? nowMs
          : undefined
      };
    });
  };

  const adjustForTimeRounds = (delta: number) => {
    const newRounds = Math.max(1, targetRounds + delta);
    onUpdate(prev => ({
      ...prev,
      targetRounds: newRounds,
      finishedBeforeCap:
        prev.roundsCompleted >= newRounds && Boolean(prev.finishedBeforeCap)
    }));
  };

  return (
    <div className="bg-gradient-to-b from-orange-950/40 via-zinc-900 to-zinc-900 border border-orange-500/40 rounded-3xl p-4 shadow-xl">
      {/* Header bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3 pb-2.5 border-b border-orange-500/20">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <div className="p-2 rounded-xl bg-orange-500/20 text-orange-400 shrink-0">
            <Flame className="w-5 h-5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[10px] font-black uppercase tracking-wider text-orange-300 bg-orange-500/20 px-2 py-0.5 rounded-md border border-orange-500/30">
                {metconLog.type.replace('_', ' ').toUpperCase()}
              </span>
              <span className="text-[10px] text-zinc-400">
                {metconLog.type === 'emom'
                  ? emomTiming
                    ? isAllMovementsEmom
                      ? `${totalEmomIntervals} intervalli · Tutti i movimenti (${formatEmomDurationLabel(totalEmomDurationSec)})`
                      : `${totalEmomIntervals} intervalli (${effectiveEmomRounds} rotazioni × ${exerciseCount} es. · ${formatEmomDurationLabel(totalEmomDurationSec)})`
                    : 'Configurazione EMOM non valida'
                  : metconLog.type === 'tabata'
                  ? tabataTiming
                    ? `${tabataTiming.totalRounds} round · 20s/10s (${formatEmomDurationLabel(tabataTiming.totalDurationSec)})`
                    : 'Configurazione Tabata non valida'
                  : metconLog.type === 'free'
                  ? 'Senza limite di tempo'
                  : metconLog.type === 'for_time'
                  ? effectiveCapSec
                    ? `Cap ${formatEmomDurationLabel(effectiveCapSec)}`
                    : 'Nessun Time Cap'
                  : metconLog.type === 'rounds_cap'
                  ? `Finestra ${formatEmomDurationLabel(roundsCapSec)}`
                  : effectiveCapSec
                  ? `Cap ${formatEmomDurationLabel(effectiveCapSec)}`
                  : ''}
              </span>
            </div>
            <h3 className="text-sm font-bold text-white mt-0.5 truncate">
              {metconLog.title}
            </h3>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onOpenCustomizer}
            className="min-h-[44px] px-3 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-xs font-semibold text-orange-300 flex items-center gap-1.5 border border-orange-500/30"
            title="Personalizza o crea metcon al momento"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
            <span>Modifica</span>
          </button>

          <button
            type="button"
            onClick={resetTimer}
            className="min-w-[44px] min-h-[44px] flex items-center justify-center text-zinc-500 hover:text-white rounded-xl hover:bg-zinc-800"
            title="Azzera timer"
            aria-label="Azzera timer Metcon"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
        </div>
      </div>

      {confirmReset && (
        <div className="mb-3 p-2.5 rounded-2xl bg-amber-500/15 border border-amber-500/40 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
            <span className="text-[11px] font-semibold text-amber-200">
              Azzerare il Metcon e i dati registrati?
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setConfirmReset(false)}
              className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-[11px] font-semibold text-zinc-300"
            >
              Annulla
            </button>
            <button
              type="button"
              onClick={executeReset}
              className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-red-500 hover:bg-red-400 text-[11px] font-bold text-white"
            >
              Conferma azzeramento
            </button>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* 1. AMRAP: TIMER COUNTDOWN + CONTAGIRI COMPLETO E PARZIALE */}
      {/* ======================================================== */}
      {metconLog.type === 'amrap' && (
        <div className="space-y-3">
          {/* Main Countdown Display */}
          <div className="bg-zinc-950/80 rounded-2xl p-3 border border-orange-500/30 flex flex-wrap items-center justify-between gap-3">
            <div>
              <span className="text-[10px] uppercase font-bold text-orange-400 tracking-wider block">
                Tempo Rimanente (Countdown)
              </span>
              <div className="text-3xl font-black font-mono text-white tracking-tight">
                {formatMinSec(amrapRemainingSec)}
              </div>
              <span className="text-[10px] text-zinc-400">
                Trascorso: {formatMinSec(elapsedSec)} / {formatMinSec(amrapCapSec)}
              </span>
            </div>

            <button
              type="button"
              onClick={toggleTimer}
              disabled={isAmrapDone}
              className={`min-h-[44px] px-4 py-2.5 rounded-2xl font-bold text-xs flex items-center gap-1.5 transition-all shadow-lg disabled:opacity-40 shrink-0 ${
                isRunning
                  ? 'bg-amber-500 hover:bg-amber-400 text-zinc-950 shadow-amber-500/20'
                  : 'bg-orange-500 hover:bg-orange-400 text-zinc-950 shadow-orange-500/20'
              }`}
            >
              {isRunning ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current" />}
              {isRunning ? 'Pausa' : 'Avvia AMRAP'}
            </button>
          </div>

          {isAmrapDone && (
            <div className="p-2.5 bg-emerald-500/15 border border-emerald-500/30 rounded-xl text-center">
              <span className="text-xs font-bold text-emerald-300 flex items-center justify-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                AMRAP completato! ({metconLog.roundsCompleted} giri
                {metconLog.partialReps > 0 ? ` + ${metconLog.partialReps} reps` : ''})
              </span>
            </div>
          )}

          {/* Quick Time Cap Selector */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
            <span className="text-[10px] text-zinc-500 font-bold uppercase shrink-0">Durata:</span>
            {[5, 8, 10, 12, 15, 20].map(m => (
              <button
                key={m}
                type="button"
                onClick={() => setAmrapCapMinutes(m)}
                className={`px-2.5 py-1 rounded-lg text-xs font-mono font-bold transition-all ${
                  amrapCapSec === m * 60
                    ? 'bg-orange-500 text-zinc-950 shadow-sm'
                    : 'bg-zinc-800/80 text-zinc-400 hover:text-white border border-zinc-700/60'
                }`}
              >
                {m}'
              </button>
            ))}
          </div>

          {/* AMRAP Contagiri Speciale */}
          <div className="bg-zinc-900/90 rounded-2xl p-3 border border-zinc-800">
            <div className="text-xs font-bold text-zinc-300 uppercase tracking-wide mb-2 flex items-center justify-between">
              <span>Contagiri AMRAP</span>
              <span className="text-orange-400 text-xs font-mono font-black">
                {metconLog.roundsCompleted} Giri {metconLog.partialReps > 0 ? `+ ${metconLog.partialReps} reps` : ''}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {/* Big +1 Round button */}
              <button
                type="button"
                onClick={() => {
                  playShortBeep(880, 0.08);
                  onUpdate(prev => ({ ...prev, roundsCompleted: prev.roundsCompleted + 1 }));
                }}
                className="min-h-[44px] py-3 bg-gradient-to-r from-orange-500 to-amber-500 hover:from-orange-400 hover:to-amber-400 active:scale-98 text-zinc-950 font-black rounded-xl text-xs flex items-center justify-center gap-1.5 shadow-md shadow-orange-500/20"
              >
                <Plus className="w-4 h-4 stroke-[3]" />
                +1 Giro Completo
              </button>

              {/* -1 Round button */}
              <button
                type="button"
                onClick={() => onUpdate(prev => ({ ...prev, roundsCompleted: Math.max(0, prev.roundsCompleted - 1) }))}
                className="min-h-[44px] py-3 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 font-semibold rounded-xl text-xs flex items-center justify-center gap-1 border border-zinc-700"
              >
                <Minus className="w-3.5 h-3.5" />
                Correggi Giro (-1)
              </button>
            </div>

            {/* Partial reps counter */}
            <div className="mt-2.5 pt-2 border-t border-zinc-800 flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] text-zinc-400">
                Ripetizioni parziali ultimo giro:
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onUpdate(prev => ({ ...prev, partialReps: Math.max(0, prev.partialReps - 1) }))}
                  aria-label="Diminuisci ripetizioni parziali"
                  className="min-w-[44px] min-h-[44px] rounded-lg bg-zinc-800 hover:bg-zinc-700 text-white font-bold flex items-center justify-center text-sm"
                >
                  -
                </button>
                <span className="font-mono font-bold text-white min-w-[28px] text-center text-xs">
                  {metconLog.partialReps}
                </span>
                <button
                  type="button"
                  onClick={() => onUpdate(prev => ({ ...prev, partialReps: prev.partialReps + 1 }))}
                  aria-label="Aumenta ripetizioni parziali"
                  className="min-w-[44px] min-h-[44px] rounded-lg bg-zinc-800 hover:bg-zinc-700 text-white font-bold flex items-center justify-center text-sm"
                >
                  +
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* 2. FOR TIME: CRONOMETRO ASCENDENTE + TARGET GIRI (+ CAP OPZ.) */}
      {/* ======================================================== */}
      {metconLog.type === 'for_time' && (
        <div className="space-y-3">
          {/* Main Stopwatch Display */}
          <div className="bg-zinc-950/80 rounded-2xl p-3 border border-orange-500/30 flex flex-wrap items-center justify-between gap-3">
            <div>
              <span className="text-[10px] uppercase font-bold text-orange-400 tracking-wider block">
                Cronometro For Time
              </span>
              <div className="text-3xl font-black font-mono text-white tracking-tight">
                {formatMinSec(elapsedSec)}
              </div>
              <span className="text-[10px] text-zinc-400">
                {effectiveCapSec ? `Time Cap: ${formatMinSec(effectiveCapSec)}` : 'Senza Time Cap'}
              </span>
            </div>

            <button
              type="button"
              onClick={toggleTimer}
              disabled={isForTimeDone || isForTimeCapReached}
              className={`min-h-[44px] px-4 py-2.5 rounded-2xl font-bold text-xs flex items-center gap-1.5 transition-all shadow-lg disabled:opacity-40 shrink-0 ${
                isRunning
                  ? 'bg-amber-500 hover:bg-amber-400 text-zinc-950 shadow-amber-500/20'
                  : 'bg-orange-500 hover:bg-orange-400 text-zinc-950 shadow-orange-500/20'
              }`}
            >
              {isRunning ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current" />}
              {isRunning ? 'Pausa' : 'Avvia Cronometro'}
            </button>
          </div>

          {/* For Time Contagiri Speciale */}
          <div className="bg-zinc-900/90 rounded-2xl p-3 border border-zinc-800">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-bold text-zinc-300 uppercase tracking-wide">
                  Contagiri For Time
                </span>
                <span className="text-[10px] text-zinc-500">
                  (Target: {targetRounds} giri)
                </span>
              </div>

              {/* Adjust target rounds */}
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => adjustForTimeRounds(-1)}
                  className="min-w-[36px] min-h-[36px] rounded-lg bg-zinc-800 text-zinc-400 hover:text-white flex items-center justify-center text-xs font-bold"
                  title="Diminuisci giri"
                  aria-label="Diminuisci giri target For Time"
                >
                  -
                </button>
                <span className="font-mono text-xs font-bold text-orange-400 px-1">
                  {targetRounds} giri
                </span>
                <button
                  type="button"
                  onClick={() => adjustForTimeRounds(1)}
                  className="min-w-[36px] min-h-[36px] rounded-lg bg-zinc-800 text-zinc-400 hover:text-white flex items-center justify-center text-xs font-bold"
                  title="Aumenta giri"
                  aria-label="Aumenta giri target For Time"
                >
                  +
                </button>
              </div>
            </div>

            {/* Rounds dots preview */}
            <div className="grid grid-cols-4 sm:grid-cols-6 gap-1.5 mb-3">
              {Array.from({ length: targetRounds }, (_, i) => {
                const isPassed = i < metconLog.roundsCompleted;
                const isCurrent = i === metconLog.roundsCompleted;
                return (
                  <div
                    key={i}
                    className={`py-1 rounded-lg text-center font-mono text-[11px] font-bold border transition-all ${
                      isPassed
                        ? 'bg-emerald-500 text-zinc-950 border-emerald-400 font-black'
                        : isCurrent
                        ? 'bg-orange-500/20 text-orange-300 border-orange-500 animate-pulse'
                        : 'bg-zinc-800 text-zinc-500 border-zinc-700/50'
                    }`}
                  >
                    G{i + 1}
                  </div>
                );
              })}
            </div>

            {/* Round Action Button / Result Banner */}
            {isForTimeDone ? (
              <div className="p-2.5 bg-emerald-500/15 border border-emerald-500/30 rounded-xl text-center space-y-1">
                <span className="text-xs font-bold text-emerald-300 flex items-center justify-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  Circuito Completato in {formatMinSec(elapsedSec)}!
                </span>
                <span className="text-[10px] text-zinc-400 block font-mono">
                  {targetRounds} giri terminati con successo
                </span>
              </div>
            ) : isForTimeCapReached ? (
              <div className="p-2.5 bg-amber-500/15 border border-amber-500/35 rounded-xl text-center space-y-1">
                <span className="text-xs font-bold text-amber-200 flex items-center justify-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 text-amber-400" />
                  Time Cap raggiunto ({formatMinSec(effectiveCapSec!)})
                </span>
                <span className="text-[10px] text-zinc-400 block font-mono">
                  {metconLog.roundsCompleted} di {targetRounds} giri completati entro il limite
                </span>
              </div>
            ) : (
              <button
                type="button"
                onClick={handleForTimeRoundComplete}
                className="w-full py-3 bg-gradient-to-r from-emerald-500 to-emerald-600 hover:from-emerald-400 hover:to-emerald-500 active:scale-98 text-zinc-950 font-black rounded-xl text-xs uppercase tracking-wider flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/20"
              >
                <Check className="w-4 h-4 stroke-[3]" />
                {metconLog.roundsCompleted + 1 === targetRounds
                  ? `🏁 Completa Ultimo Giro e Ferma Tempo`
                  : `Completa Giro ${metconLog.roundsCompleted + 1} di ${targetRounds}`}
              </button>
            )}
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* 2B. ROUNDS CAP: FINESTRA A TEMPO (COUNTDOWN) + MAX GIRI   */}
      {/* ======================================================== */}
      {metconLog.type === 'rounds_cap' && (
        <div className="space-y-3">
          {/* Main Countdown Window Display */}
          <div className="bg-zinc-950/80 rounded-2xl p-3 border border-orange-500/30 flex flex-wrap items-center justify-between gap-3">
            <div>
              <span className="text-[10px] uppercase font-bold text-orange-400 tracking-wider block">
                Finestra a Tempo (Rounds Cap)
              </span>
              <div className="text-3xl font-black font-mono text-white tracking-tight">
                {formatMinSec(roundsCapRemainingSec)}
              </div>
              <span className="text-[10px] text-zinc-400">
                Trascorso: {formatMinSec(elapsedSec)} / {formatMinSec(roundsCapSec)}
              </span>
            </div>

            <button
              type="button"
              onClick={toggleTimer}
              disabled={isRoundsCapDone}
              className={`min-h-[44px] px-4 py-2.5 rounded-2xl font-bold text-xs flex items-center gap-1.5 transition-all shadow-lg disabled:opacity-40 shrink-0 ${
                isRunning
                  ? 'bg-amber-500 hover:bg-amber-400 text-zinc-950 shadow-amber-500/20'
                  : 'bg-orange-500 hover:bg-orange-400 text-zinc-950 shadow-orange-500/20'
              }`}
            >
              {isRunning ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current" />}
              {isRunning ? 'Pausa' : 'Avvia Rounds Cap'}
            </button>
          </div>

          {isRoundsCapDone && (
            <div className="p-2.5 bg-emerald-500/15 border border-emerald-500/30 rounded-xl text-center">
              <span className="text-xs font-bold text-emerald-300 flex items-center justify-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                Finestra Rounds Cap terminata! ({metconLog.roundsCompleted} giri completati
                {metconLog.partialReps > 0 ? ` + ${metconLog.partialReps} reps` : ''})
              </span>
            </div>
          )}

          <div className="bg-zinc-900/90 rounded-2xl p-3 border border-zinc-800">
            <div className="text-xs font-bold text-zinc-300 uppercase tracking-wide mb-2 flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-1.5">
                <span>Contagiri Rounds Cap</span>
                {metconLog.targetRounds && metconLog.targetRounds > 0 && (
                  <span className="text-[10px] font-normal text-zinc-400">
                    (Rif.: {metconLog.targetRounds} giri)
                  </span>
                )}
              </div>
              <span className="text-orange-400 text-xs font-mono font-black">
                {metconLog.roundsCompleted} Giri {metconLog.partialReps > 0 ? `+ ${metconLog.partialReps} reps` : ''}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  playShortBeep(880, 0.08);
                  onUpdate(prev => ({
                    ...prev,
                    roundsCompleted: prev.roundsCompleted + 1,
                    finishedBeforeCap: false
                  }));
                }}
                className="min-h-[44px] py-3 bg-gradient-to-r from-orange-500 to-amber-500 hover:from-orange-400 hover:to-amber-400 active:scale-98 text-zinc-950 font-black rounded-xl text-xs flex items-center justify-center gap-1.5 shadow-md shadow-orange-500/20"
              >
                <Plus className="w-4 h-4 stroke-[3]" />
                +1 Giro Completo
              </button>

              <button
                type="button"
                onClick={() =>
                  onUpdate(prev => ({
                    ...prev,
                    roundsCompleted: Math.max(0, prev.roundsCompleted - 1),
                    finishedBeforeCap: false
                  }))
                }
                className="min-h-[44px] py-3 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 font-semibold rounded-xl text-xs flex items-center justify-center gap-1 border border-zinc-700"
              >
                <Minus className="w-3.5 h-3.5" />
                Correggi Giro (-1)
              </button>
            </div>

            <div className="mt-2.5 pt-2 border-t border-zinc-800 flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] text-zinc-400">
                Ripetizioni parziali ultimo giro:
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onUpdate(prev => ({ ...prev, partialReps: Math.max(0, prev.partialReps - 1) }))}
                  aria-label="Diminuisci ripetizioni parziali"
                  className="min-w-[44px] min-h-[44px] rounded-lg bg-zinc-800 hover:bg-zinc-700 text-white font-bold flex items-center justify-center text-sm"
                >
                  -
                </button>
                <span className="font-mono font-bold text-white min-w-[28px] text-center text-xs">
                  {metconLog.partialReps}
                </span>
                <button
                  type="button"
                  onClick={() => onUpdate(prev => ({ ...prev, partialReps: prev.partialReps + 1 }))}
                  aria-label="Aumenta ripetizioni parziali"
                  className="min-w-[44px] min-h-[44px] rounded-lg bg-zinc-800 hover:bg-zinc-700 text-white font-bold flex items-center justify-center text-sm"
                >
                  +
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* 3. EMOM: CONTA IL MINUTO O FRAZIONI PER NUMERO DI GIRI MULTIPLO DEGLI ESERCIZI */}
      {/* ======================================================== */}
      {metconLog.type === 'emom' && emomTimingError && (
        <div
          role="alert"
          data-testid="emom-invalid-config-banner"
          className="bg-amber-950/35 border border-amber-500/40 rounded-2xl p-3.5 space-y-2.5"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <div className="space-y-1 min-w-0">
              <div className="text-xs font-bold text-amber-200">
                Configurazione EMOM non valida
              </div>
              <p className="text-[11px] text-amber-100/80 leading-snug">
                {emomTimingError}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onOpenCustomizer}
              className="min-h-[44px] px-3 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-bold flex items-center gap-1.5"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              Correggi configurazione
            </button>
            {isRunning && (
              <button
                type="button"
                onClick={toggleTimer}
                className="min-h-[44px] px-3 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-semibold"
              >
                Ferma timer
              </button>
            )}
          </div>
        </div>
      )}

      {metconLog.type === 'emom' && emomTiming && (
        <div className="space-y-3">
          {/* EMOM Interval Fraction Selector */}
          <div className="flex items-center justify-between bg-zinc-950/70 p-2 rounded-2xl border border-zinc-800 flex-wrap gap-2">
            <span className="text-[10px] font-bold uppercase text-zinc-400 tracking-wider">
              Frazione EMOM:
            </span>
            <div className="flex flex-wrap items-center gap-1">
              {[
                { label: '30s', val: 30 },
                { label: '45s', val: 45 },
                { label: '1 Min (60s)', val: 60 },
                { label: '90s', val: 90 },
                { label: '2 Min', val: 120 }
              ].map(opt => (
                <button
                  key={opt.val}
                  type="button"
                  onClick={() => setEmomIntervalFraction(opt.val)}
                  className={`min-h-[36px] px-2.5 py-1 rounded-lg text-[11px] font-mono font-bold transition-all ${
                    intervalSec === opt.val
                      ? 'bg-orange-500 text-zinc-950 shadow-sm'
                      : 'bg-zinc-800 text-zinc-400 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Adjust Target Rounds / Intervals */}
          <div className="flex flex-wrap items-center justify-between bg-zinc-950/70 px-3 py-1.5 rounded-2xl border border-zinc-800 gap-2">
            <div className="text-[11px] text-zinc-300 min-w-0">
              {isAllMovementsEmom ? (
                <>
                  <span className="font-bold text-orange-400">{totalEmomIntervals} Intervalli Totali</span> · Tutti i{' '}
                  {movements.length} movimenti ({formatEmomDurationLabel(totalEmomDurationSec)})
                </>
              ) : (
                <>
                  <span className="font-bold text-orange-400">{exerciseCount} Esercizi</span> × {effectiveEmomRounds}{' '}
                  Rotazioni = <span className="font-bold text-white">{totalEmomIntervals} Intervalli Totali</span> (
                  {formatEmomDurationLabel(totalEmomDurationSec)})
                </>
              )}
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <span className="text-[10px] text-zinc-500 uppercase font-bold">
                {isAllMovementsEmom ? 'Intervalli:' : 'Rotazioni:'}
              </span>
              <button
                type="button"
                onClick={() => adjustEmomRounds(-1)}
                aria-label="Diminuisci rotazioni EMOM"
                className="min-w-[36px] min-h-[36px] rounded-lg bg-zinc-800 text-zinc-300 hover:text-white flex items-center justify-center text-xs font-bold"
              >
                -
              </button>
              <span className="font-mono text-xs font-black text-white px-1">
                {effectiveEmomRounds}
              </span>
              <button
                type="button"
                onClick={() => adjustEmomRounds(1)}
                aria-label="Aumenta rotazioni EMOM"
                className="min-w-[36px] min-h-[36px] rounded-lg bg-zinc-800 text-zinc-300 hover:text-white flex items-center justify-center text-xs font-bold"
              >
                +
              </button>
            </div>
          </div>

          {/* Main EMOM Clock Display */}
          <div className="bg-zinc-950/90 rounded-2xl p-3.5 border border-orange-500/40 shadow-inner">
            <div className="flex items-center justify-between mb-2">
              <div>
                <span className="text-[10px] uppercase font-bold text-orange-400 tracking-wider block">
                  Intervallo Corrente (EMOM {intervalSec}s · {isAllMovementsEmom ? 'All Movements' : 'Alternating Station'})
                </span>
                <div className="text-2xl font-black font-mono text-white">
                  Intervallo {currentEmomInterval} di {totalEmomIntervals}
                </div>
                <span className="text-[10px] text-zinc-400">
                  {isAllMovementsEmom
                    ? `Tutti i ${movements.length} movimenti in questo intervallo`
                    : `Rotazione ${currentEmomRound} di ${effectiveEmomRounds} • Es. ${currentEmomExerciseIdx + 1} di ${exerciseCount}`}
                </span>
              </div>

              {/* Second countdown of the current minute / fraction */}
              <div className="text-right">
                <span className="text-[10px] uppercase font-bold text-zinc-400 block">
                  Fine Intervallo
                </span>
                <div className={`text-3xl font-black font-mono ${secondsLeftInCurrentInterval <= 5 ? 'text-red-400 animate-pulse' : 'text-orange-300'}`}>
                  {secondsLeftInCurrentInterval}s
                </div>
              </div>
            </div>

            {/* Progress bar of current interval fraction */}
            <div className="w-full bg-zinc-800 rounded-full h-2 overflow-hidden mb-3">
              <div
                className="bg-gradient-to-r from-orange-500 to-amber-400 h-full transition-all duration-300"
                style={{ width: `${emomProgressPercent}%` }}
              />
            </div>

            {/* Active exercise banner for this specific interval */}
            {isAllMovementsEmom ? (
              <div className="p-3 bg-gradient-to-r from-orange-500/20 to-zinc-900 border border-orange-500/40 rounded-xl mb-2.5 space-y-1.5">
                <div className="text-[10px] font-black uppercase tracking-wider text-orange-400 flex items-center justify-between">
                  <span>👉 TUTTI I MOVIMENTI (INTERVALLO {currentEmomInterval}/{totalEmomIntervals})</span>
                  <span className="font-mono text-white font-bold">{secondsLeftInCurrentInterval}s rimasti</span>
                </div>
                <div className="space-y-1">
                  {movements.map((mov, idx) => (
                    <div key={idx} className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-bold text-white truncate">
                        {idx + 1}. {mov.name}
                      </span>
                      <span className="text-orange-200 font-semibold font-mono shrink-0">
                        {formatMetconMovementMeta(mov, { separator: ' • ' })}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <>
                {activeEmomMovement && (
                  <div className="p-3 bg-gradient-to-r from-orange-500/20 to-zinc-900 border border-orange-500/40 rounded-xl mb-2.5">
                    <div className="text-[10px] font-black uppercase tracking-wider text-orange-400 mb-1 flex items-center justify-between">
                      <span>👉 ESERCIZIO ATTIVO (INTERVALLO {currentEmomInterval}/{totalEmomIntervals})</span>
                      <span className="font-mono text-white font-bold">{secondsLeftInCurrentInterval}s rimasti</span>
                    </div>
                    <div className="text-sm font-black text-white">
                      {activeEmomMovement.name}
                    </div>
                    <div className="text-xs text-orange-200 font-semibold font-mono mt-0.5">
                      {formatMetconMovementMeta(activeEmomMovement, { separator: ' • ' })}
                    </div>
                  </div>
                )}

                {/* Next incoming exercise preview */}
                {currentEmomInterval < totalEmomIntervals && nextEmomMovement && (
                  <div className="text-[11px] text-zinc-400 px-1 py-1 bg-zinc-900/60 rounded-lg flex items-center justify-between mb-3 border border-zinc-800">
                    <span className="text-zinc-500">Prossimo (Intervallo {currentEmomInterval + 1}):</span>
                    <span className="font-semibold text-zinc-300 truncate max-w-[200px]">
                      {nextEmomMovement.name}
                    </span>
                  </div>
                )}
              </>
            )}

            {/* Finished state banner */}
            {isEmomFinished && (
              <div className="p-2.5 bg-emerald-500/20 border border-emerald-500/40 rounded-xl text-center mb-3">
                <span className="text-xs font-bold text-emerald-300 flex items-center justify-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  EMOM Completato con successo! Tutti i {totalEmomIntervals} intervalli conclusi.
                </span>
              </div>
            )}

            {/* EMOM Controls: Play/Pause and FastForward */}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={toggleTimer}
                className={`flex-1 min-h-[44px] py-2.5 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 transition-all shadow-md ${
                  isRunning
                    ? 'bg-amber-500 hover:bg-amber-400 text-zinc-950 shadow-amber-500/20'
                    : 'bg-orange-500 hover:bg-orange-400 text-zinc-950 shadow-orange-500/20'
                }`}
              >
                {isRunning ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current" />}
                {isRunning ? 'Pausa EMOM' : 'Avvia Timer EMOM'}
              </button>

              <button
                type="button"
                onClick={handleSkipToNextEmomInterval}
                disabled={isEmomFinished}
                className="min-w-[44px] min-h-[44px] px-3 py-2.5 bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-zinc-300 rounded-xl text-xs font-bold flex items-center justify-center gap-1 border border-zinc-700"
                title="Salta subito al prossimo intervallo"
                aria-label="Salta al prossimo intervallo EMOM"
              >
                <FastForward className="w-4 h-4 text-orange-400" />
                <span className="hidden sm:inline">Prossimo</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* 4. TABATA (20s LAVORO / 10s RECUPERO) */}
      {/* ======================================================== */}
      {metconLog.type === 'tabata' && tabataTimingError && (
        <div
          role="alert"
          data-testid="tabata-invalid-config-banner"
          className="bg-amber-950/35 border border-amber-500/40 rounded-2xl p-3.5 space-y-2.5"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <div className="space-y-1 min-w-0">
              <div className="text-xs font-bold text-amber-200">
                Configurazione Tabata non valida
              </div>
              <p className="text-[11px] text-amber-100/80 leading-snug">
                {tabataTimingError}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onOpenCustomizer}
              className="min-h-[44px] px-3 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-bold flex items-center gap-1.5"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              Correggi configurazione
            </button>
            {isRunning && (
              <button
                type="button"
                onClick={toggleTimer}
                className="min-h-[44px] px-3 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-semibold"
              >
                Ferma timer
              </button>
            )}
          </div>
        </div>
      )}

      {metconLog.type === 'tabata' && tabataSnapshot && (
        <div className="space-y-3">
          <div
            className={`rounded-2xl p-3.5 border transition-colors ${
              tabataSnapshot.isCompleted
                ? 'bg-emerald-950/30 border-emerald-500/40'
                : tabataSnapshot.phase === 'work'
                ? 'bg-orange-950/35 border-orange-500/50'
                : 'bg-cyan-950/35 border-cyan-500/50'
            }`}
          >
            <div className="flex items-center justify-between gap-2 mb-2.5">
              <div>
                <span
                  className={`inline-block text-[10px] uppercase font-black tracking-wider px-2 py-0.5 rounded-md border mb-1 ${
                    tabataSnapshot.isCompleted
                      ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                      : tabataSnapshot.phase === 'work'
                      ? 'bg-orange-500/20 text-orange-300 border-orange-500/40'
                      : 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40'
                  }`}
                >
                  {tabataSnapshot.isCompleted
                    ? 'Tabata Completato'
                    : tabataSnapshot.phase === 'work'
                    ? 'Fase Lavoro · 20s'
                    : 'Fase Recupero · 10s'}
                </span>
                <div className="text-lg font-black font-mono text-white">
                  Round {tabataSnapshot.currentRound} di {tabataSnapshot.totalRounds}
                </div>
                <span className="text-[10px] text-zinc-400 font-mono">
                  Trascorso: {formatMinSec(elapsedSec)} / {formatMinSec(tabataSnapshot.totalDurationSec)}
                  {tabataSnapshot.isPartialFinalRound ? ' · ultimo round parziale' : ''}
                </span>
              </div>

              <div className="text-right shrink-0">
                <span className="text-[10px] uppercase font-bold text-zinc-400 block">
                  {tabataSnapshot.isCompleted ? 'Fine' : 'Restante Fase'}
                </span>
                <div
                  data-testid="tabata-phase-remaining"
                  className={`text-3xl font-black font-mono ${
                    tabataSnapshot.isCompleted
                      ? 'text-emerald-300'
                      : tabataSnapshot.phase === 'work'
                      ? 'text-orange-300'
                      : 'text-cyan-300'
                  }`}
                >
                  {tabataSnapshot.phaseRemainingSec}s
                </div>
              </div>
            </div>

            <div className="w-full bg-zinc-800 rounded-full h-2 overflow-hidden mb-3">
              <div
                className={`h-full transition-all duration-300 ${
                  tabataSnapshot.isCompleted
                    ? 'bg-emerald-400'
                    : tabataSnapshot.phase === 'work'
                    ? 'bg-gradient-to-r from-orange-500 to-amber-400'
                    : 'bg-gradient-to-r from-cyan-500 to-sky-400'
                }`}
                style={{ width: `${tabataSnapshot.phaseProgressPct}%` }}
              />
            </div>

            <button
              type="button"
              onClick={toggleTimer}
              disabled={tabataSnapshot.isCompleted}
              className={`w-full min-h-[44px] py-2.5 px-4 rounded-2xl font-bold text-xs flex items-center justify-center gap-1.5 transition-all shadow-lg disabled:opacity-40 ${
                isRunning
                  ? 'bg-amber-500 hover:bg-amber-400 text-zinc-950'
                  : 'bg-orange-500 hover:bg-orange-400 text-zinc-950'
              }`}
            >
              {isRunning ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current" />}
              {isRunning ? 'Pausa' : 'Avvia'}
            </button>
          </div>

          {tabataSnapshot.isCompleted && (
            <div className="p-2.5 bg-emerald-500/20 border border-emerald-500/40 rounded-xl text-center">
              <span className="text-xs font-bold text-emerald-300 flex items-center justify-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                Tabata completato!
              </span>
            </div>
          )}
        </div>
      )}

      {/* ======================================================== */}
      {/* 5. FREE TIMER */}
      {/* ======================================================== */}
      {metconLog.type === 'free' && (
        <div className="space-y-3">
          <div className="bg-zinc-950/80 rounded-2xl p-3 border border-orange-500/30 flex flex-wrap items-center justify-between gap-3">
            <div>
              <span className="text-[10px] uppercase font-bold text-orange-400 tracking-wider block">
                Timer Circuito Libero
              </span>
              <div className="text-3xl font-black font-mono text-white tracking-tight">
                {formatMinSec(elapsedSec)}
              </div>
              <span className="text-[10px] text-zinc-400">
                Nessun time cap o completamento automatico
              </span>
            </div>

            <button
              type="button"
              onClick={toggleTimer}
              className={`min-h-[44px] px-4 py-2.5 rounded-2xl font-bold text-xs flex items-center gap-1.5 transition-all shadow-lg shrink-0 ${
                isRunning
                  ? 'bg-amber-500 hover:bg-amber-400 text-zinc-950'
                  : 'bg-orange-500 hover:bg-orange-400 text-zinc-950'
              }`}
            >
              {isRunning ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current" />}
              {isRunning ? 'Pausa' : 'Avvia'}
            </button>
          </div>
        </div>
      )}

      {/* Movements list overview with loads */}
      <div className="mt-3 bg-zinc-950/80 rounded-2xl p-3 border border-zinc-800 space-y-1.5">
        <div className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider mb-1 flex items-center justify-between">
          <span>Sequenza Movimenti ({movements.length})</span>
          <span className="text-orange-400 font-mono text-[10px]">
            {metconLog.type === 'emom'
              ? emomTiming
                ? isAllMovementsEmom
                  ? `${effectiveEmomRounds} intervalli · Tutti i movimenti`
                  : `Rotazione ${effectiveEmomRounds} giri`
                : 'Configurazione non valida'
              : metconLog.type === 'tabata'
              ? tabataTiming
                ? `${tabataTiming.totalRounds} round · 20s/10s`
                : 'Configurazione non valida'
              : metconLog.type === 'for_time'
              ? `${targetRounds} giri target`
              : metconLog.type === 'rounds_cap'
              ? metconLog.targetRounds && metconLog.targetRounds > 0
                ? `Rif. ${metconLog.targetRounds} giri`
                : 'Max giri nella finestra'
              : metconLog.type === 'amrap'
              ? 'Max giri nel tempo'
              : 'Circuito libero'}
          </span>
        </div>
        {movements.map((mov, mi) => (
          <div key={mi} className="flex items-center justify-between text-xs py-1 border-b border-zinc-800/60 last:border-b-0">
            <span className="text-zinc-200 font-medium truncate pr-2">
              {mi + 1}. {mov.name}
            </span>
            <span className="font-mono text-orange-300 text-[11px] shrink-0 font-semibold">
              {formatMetconMovementMeta(mov)}
            </span>
          </div>
        ))}
      </div>

      {/* Template instructions (read-only guidance, separate from athlete sensations) */}
      {metconLog.instructions && (
        <div className="mt-3 px-3 py-2 bg-zinc-950/70 border border-zinc-800 rounded-xl text-[11px] text-zinc-400 leading-snug">
          <span className="font-semibold text-zinc-300">Note circuito: </span>
          {metconLog.instructions}
        </div>
      )}

      {/* Sensations input */}
      <div className="mt-3">
        <label className="block text-[11px] font-semibold text-zinc-400 mb-1">
          Sensazioni & Note Metcon (carichi usati, RPE, ritmo, transizioni)
        </label>
        <input
          type="text"
          placeholder="Es. 4 giri unbroken con 30kg sui thruster, fiato ok..."
          value={metconLog.sensations || ''}
          onFocus={e => e.currentTarget.select()}
          onChange={e => onUpdate(prev => ({ ...prev, sensations: e.target.value }))}
          className="w-full bg-zinc-800 border border-zinc-700/80 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-orange-500"
        />
      </div>
    </div>
  );
};
