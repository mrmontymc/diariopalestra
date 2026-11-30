import React, { useState, useEffect, useRef } from 'react';
import { useWorkout } from '../context/WorkoutContext';
import { useHeartRate } from '../context/HeartRateContext';
import { useTheme } from '../context/ThemeContext';
import { HeartRateModal } from './HeartRateModal';
import { ActiveTimeInterval, CardioSessionConfig } from '../types/workout';
import {
  appendActiveInterval,
  calculateSessionCalories,
  closeActiveIntervals,
  isLiveCardioTargetCompleted
} from '../utils/calorieCalculator';
import {
  HEART_RATE_ZONES,
  getHeartRateZoneInfo,
} from '../utils/heartRateZones';
import {
  Play,
  Pause,
  CheckCircle2,
  Heart,
  Bluetooth,
  Flame,
  Activity,
  Timer,
  X,
  FastForward,
  Plus,
  Minus,
  Battery,
  Moon,
  Layers,
} from 'lucide-react';
import { playShortBeep, playTimerFinishBeep, playCountdownWarningBeep } from '../utils/audio';

export const ActiveCardioWorkoutView: React.FC = () => {
  const {
    activeSession,
    finishWorkout,
    discardActiveWorkout,
    userProfile,
  } = useWorkout();
  const { isApple3D, toggleUiTheme } = useTheme();

  const {
    isConnected: isHrConnected,
    isConnecting: isHrConnecting,
    connectionStatus: hrConnectionStatus,
    canReconnect: canHrReconnect,
    isSimulated: isHrSimulated,
    deviceName,
    currentBpm,
    avgBpm,
    maxBpm,
    batteryLevel,
    samples: hrSamples,
    zoneBreakdown,
    reconnect: reconnectHr,
    getSessionData,
    resetSessionData,
  } = useHeartRate();

  const config: CardioSessionConfig = activeSession?.cardioSessionConfig || {
    activity: 'vogatore',
    activityLabel: 'Vogatore',
    mode: 'steady',
    targetDurationMin: 20,
  };

  const isIntervals = config.mode === 'intervals';
  const intervalConfig = config.intervals || { rounds: 8, workSec: 20, restSec: 10 };

  // All React hooks MUST be declared unconditionally before any early return
  const [isPaused, setIsPaused] = useState<boolean>(false);

  const [elapsedSec, setElapsedSec] = useState<number>(() => {
    if (activeSession?.startTime) {
      return Math.max(0, Math.floor((Date.now() - activeSession.startTime) / 1000));
    }
    return 0;
  });

  const [showHeartRateModal, setShowHeartRateModal] = useState<boolean>(false);
  const [showFinishConfirm, setShowFinishConfirm] = useState<boolean>(false);
  const [showDiscardConfirm, setShowDiscardConfirm] = useState<boolean>(false);

  // Interval-specific state
  const [currentRound, setCurrentRound] = useState<number>(1);
  const [phase, setPhase] = useState<'work' | 'rest'>('work');
  const [phaseSecondsLeft, setPhaseSecondsLeft] = useState<number>(intervalConfig.workSec);

  // Stable refs for interval engine (avoids side effects inside React state updaters)
  const phaseRef = useRef(phase);
  phaseRef.current = phase;

  const currentRoundRef = useRef(currentRound);
  currentRoundRef.current = currentRound;

  const phaseSecondsLeftRef = useRef(phaseSecondsLeft);
  phaseSecondsLeftRef.current = phaseSecondsLeft;

  const intervalConfigRef = useRef(intervalConfig);
  intervalConfigRef.current = intervalConfig;

  const activeSessionId = activeSession?.id ?? null;
  const activeSessionStartTime = activeSession?.startTime ?? null;
  const initialWorkSec = intervalConfig.workSec;
  const prevSessionIdRef = useRef<string | null>(activeSessionId);
  const activeIntervalsRef = useRef<ActiveTimeInterval[]>([
    { startMs: activeSessionStartTime || Date.now() }
  ]);

  useEffect(() => {
    if (prevSessionIdRef.current !== activeSessionId) {
      prevSessionIdRef.current = activeSessionId;
      const initMs = activeSessionStartTime || Date.now();
      activeIntervalsRef.current = [{ startMs: initMs }];
      setIsPaused(false);
      setElapsedSec(
        activeSessionStartTime
          ? Math.max(0, Math.floor((Date.now() - activeSessionStartTime) / 1000))
          : 0
      );
      setCurrentRound(1);
      currentRoundRef.current = 1;
      setPhase('work');
      phaseRef.current = 'work';
      setPhaseSecondsLeft(initialWorkSec);
      phaseSecondsLeftRef.current = initialWorkSec;
      setShowFinishConfirm(false);
      setShowDiscardConfirm(false);
    }
  }, [activeSessionId, activeSessionStartTime, initialWorkSec]);

  // Main 1-second workout timer tick (runs continuously, independent of BLE updates)
  useEffect(() => {
    if (!activeSessionId || isPaused) return;

    const interval = window.setInterval(() => {
      // 1. Advance elapsed workout time
      setElapsedSec(prev => prev + 1);

      // 2. Interval mode countdown using pure state updates
      if (isIntervals) {
        const prevSec = phaseSecondsLeftRef.current;
        if (prevSec <= 4 && prevSec > 1) {
          playCountdownWarningBeep();
        }

        if (prevSec <= 1) {
          playTimerFinishBeep();
          const curPhase = phaseRef.current;
          const curRound = currentRoundRef.current;
          const cfg = intervalConfigRef.current;

          if (curPhase === 'work') {
            phaseRef.current = 'rest';
            phaseSecondsLeftRef.current = cfg.restSec;
            setPhase('rest');
            setPhaseSecondsLeft(cfg.restSec);
          } else if (curRound >= cfg.rounds) {
            phaseSecondsLeftRef.current = 0;
            setPhaseSecondsLeft(0);
            activeIntervalsRef.current = closeActiveIntervals(
              activeIntervalsRef.current,
              Date.now()
            );
            setIsPaused(true);
          } else {
            const nextRound = curRound + 1;
            currentRoundRef.current = nextRound;
            phaseRef.current = 'work';
            phaseSecondsLeftRef.current = cfg.workSec;
            setCurrentRound(nextRound);
            setPhase('work');
            setPhaseSecondsLeft(cfg.workSec);
          }
        } else {
          const nextSec = prevSec - 1;
          phaseSecondsLeftRef.current = nextSec;
          setPhaseSecondsLeft(nextSec);
        }
      }
    }, 1000);

    return () => window.clearInterval(interval);
  }, [activeSessionId, isPaused, isIntervals]);

  // Guard: if no active session
  if (!activeSession) return null;

  // Format mm:ss
  const formatTime = (totalSeconds: number) => {
    const mins = Math.floor(Math.max(0, totalSeconds) / 60);
    const secs = Math.max(0, totalSeconds) % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  // Format short zone duration
  const formatZoneSec = (seconds: number) => {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    if (m === 0) return `${s}"`;
    return `${m}'${s.toString().padStart(2, '0')}"`;
  };

  // Skip interval manually
  const handleSkipPhase = () => {
    playShortBeep(784, 0.15);
    if (phase === 'work') {
      phaseRef.current = 'rest';
      phaseSecondsLeftRef.current = intervalConfig.restSec;
      setPhase('rest');
      setPhaseSecondsLeft(intervalConfig.restSec);
    } else {
      if (currentRound >= intervalConfig.rounds) {
        phaseSecondsLeftRef.current = 0;
        setPhaseSecondsLeft(0);
        activeIntervalsRef.current = closeActiveIntervals(
          activeIntervalsRef.current,
          Date.now()
        );
        setIsPaused(true);
      } else {
        const nextRound = currentRound + 1;
        currentRoundRef.current = nextRound;
        phaseRef.current = 'work';
        phaseSecondsLeftRef.current = intervalConfig.workSec;
        setCurrentRound(nextRound);
        setPhase('work');
        setPhaseSecondsLeft(intervalConfig.workSec);
      }
    }
  };

  // Target duration calculation for steady state
  const targetTotalSec = (config.targetDurationMin || 20) * 60;
  const steadyProgressPercent = Math.min(100, Math.round((elapsedSec / targetTotalSec) * 100));

  const effectiveProfile = config.userProfile || userProfile;
  const liveCardioSnapshot = {
    ...activeSession,
    durationSec: elapsedSec,
    cardioLog: undefined,
    cardioLiveState:
      elapsedSec > 0
        ? {
            status: isPaused ? ('paused' as const) : ('running' as const),
            equipment: config.activity,
            mode: config.mode,
            targetDurationSec: targetTotalSec,
            elapsedSec,
            activeIntervals: activeIntervalsRef.current,
            caloriesKcal: 0,
            intervals: config.intervals,
            currentRound: isIntervals ? currentRound : undefined,
            phase: isIntervals ? phase : undefined,
            phaseSecondsLeft: isIntervals ? phaseSecondsLeft : undefined,
          }
        : undefined,
  };
  const liveEstimate = calculateSessionCalories(
    liveCardioSnapshot,
    [],
    effectiveProfile,
    {
      isConnected: isHrConnected,
      isSimulated: isHrSimulated,
      currentBpm: isHrSimulated ? null : currentBpm,
      avgBpm: isHrSimulated ? 0 : avgBpm,
      samples: hrSamples,
    }
  );
  const estimatedCalories = liveEstimate.totalKcal;

  const currentZone = getHeartRateZoneInfo(currentBpm);

  const handleTogglePause = () => {
    const nowMs = Date.now();
    setIsPaused(prev => {
      const nextPaused = !prev;
      if (nextPaused) {
        activeIntervalsRef.current = closeActiveIntervals(activeIntervalsRef.current, nowMs);
      } else {
        activeIntervalsRef.current = appendActiveInterval(activeIntervalsRef.current, nowMs);
      }
      return nextPaused;
    });
  };

  // Terminate & Save
  const handleConfirmFinish = () => {
    const nowMs = Date.now();
    const hrData = getSessionData();

    if (elapsedSec <= 0) {
      finishWorkout(hrData, {
        durationSec: 0,
        cardioLog: {
          equipment: config.activity,
          durationMin: 0,
          caloriesKcal: 0,
          executionStatus: 'skipped',
          sensations: `Sessione ${config.activityLabel} saltata.`,
          mode: config.mode,
          intervalsCompleted: isIntervals ? 0 : undefined,
          totalIntervals: isIntervals ? intervalConfig.rounds : undefined,
        },
        estimatedCaloriesKcal: 0,
        calorieSource: 'exercises',
      });
      resetSessionData();
      setShowFinishConfirm(false);
      return;
    }

    const durationMinRounded = Math.max(1, Math.round(elapsedSec / 60));
    const finalizedIntervals = closeActiveIntervals(activeIntervalsRef.current, nowMs);
    const provisionalLiveState = {
      status: 'paused' as const,
      equipment: config.activity,
      mode: config.mode,
      targetDurationSec: targetTotalSec,
      elapsedSec,
      activeIntervals: finalizedIntervals,
      caloriesKcal: 0,
      intervals: config.intervals,
      currentRound: isIntervals ? currentRound : undefined,
      phase: isIntervals ? phase : undefined,
      phaseSecondsLeft: isIntervals ? phaseSecondsLeft : undefined,
    };
    const isCompletedTarget = isLiveCardioTargetCompleted(provisionalLiveState);

    const finalSnapshot = {
      ...activeSession,
      durationSec: elapsedSec,
      heartRateData: hrData,
      cardioLog: undefined,
      cardioLiveState: {
        ...provisionalLiveState,
        status: isCompletedTarget ? ('completed' as const) : ('paused' as const),
      },
    };
    const finalEstimate = calculateSessionCalories(finalSnapshot, [], effectiveProfile);

    const cardioLogPayload = {
      equipment: config.activity,
      durationMin: durationMinRounded,
      caloriesKcal: finalEstimate.totalKcal,
      executionStatus: isCompletedTarget ? ('completed' as const) : ('started' as const),
      sensations:
        config.mode === 'intervals'
          ? isCompletedTarget
            ? `Sessione ${config.activityLabel} ad intervalli completata (${currentRound}/${intervalConfig.rounds} giri, ${intervalConfig.workSec}"/${intervalConfig.restSec}").`
            : `Sessione ${config.activityLabel} ad intervalli parziale (${currentRound}/${intervalConfig.rounds} giri, ${intervalConfig.workSec}"/${intervalConfig.restSec}").`
          : isCompletedTarget
          ? `Sessione ${config.activityLabel} a tempo completata.`
          : `Sessione ${config.activityLabel} a tempo interrotta prima del target.`,
      mode: config.mode,
      intervalsCompleted: isIntervals ? currentRound : undefined,
      totalIntervals: isIntervals ? intervalConfig.rounds : undefined,
    };

    finishWorkout(hrData, {
      durationSec: elapsedSec,
      cardioLog: cardioLogPayload,
      estimatedCaloriesKcal: finalEstimate.totalKcal,
      calorieSource: finalEstimate.source,
    });
    resetSessionData();
    setShowFinishConfirm(false);
  };

  return (
    <div className="p-3 sm:p-4 space-y-3 pb-32 text-zinc-100 max-w-md mx-auto">
      {/* 1. COMPACT HEADER BAR: Clean 2-Row Layout, Never Overflows */}
      <div className="bg-zinc-900 border border-zinc-800 rounded-3xl p-3 shadow-xl space-y-2.5">
        {/* Row 1: Activity Name + Mode & Control Actions */}
        <div className="flex items-center justify-between gap-2">
          {/* Left: Activity Title */}
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-rose-500 to-orange-500 flex items-center justify-center text-white font-bold shadow-md shadow-rose-500/20 shrink-0">
              <Activity className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-[10px] uppercase font-bold text-rose-400 tracking-wider">
                Seduta Cardio
              </div>
              <div className="flex items-center gap-1.5 truncate">
                <span className="text-sm font-extrabold text-white truncate">
                  {config.activityLabel}
                </span>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-zinc-800 text-zinc-300 font-semibold border border-zinc-700 shrink-0">
                  {isIntervals ? 'Intervalli' : 'A Tempo'}
                </span>
              </div>
            </div>
          </div>

          {/* Right: Controls (Theme, Pause, Termina, Close) */}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={toggleUiTheme}
              className="p-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-300 border border-zinc-700 transition-colors apple3d:text-emerald-700"
              title={isApple3D ? 'Passa a tema Scuro' : 'Passa a grafica Apple 3D'}
              aria-label={isApple3D ? 'Passa a tema Scuro' : 'Passa a grafica Apple 3D'}
            >
              {isApple3D ? <Moon className="w-3.5 h-3.5" /> : <Layers className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              onClick={handleTogglePause}
              className={`p-2 rounded-xl text-xs font-bold flex items-center justify-center border transition-all ${
                isPaused
                  ? 'bg-emerald-500 text-zinc-950 border-emerald-400 shadow-md shadow-emerald-500/20 animate-pulse'
                  : 'bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border-zinc-700'
              }`}
              title={isPaused ? 'Riprendi' : 'Metti in pausa'}
            >
              {isPaused ? <Play className="w-4 h-4 fill-current" /> : <Pause className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={() => setShowFinishConfirm(true)}
              className="px-3 py-2 bg-emerald-500 hover:bg-emerald-400 active:scale-98 text-zinc-950 font-black rounded-xl text-xs flex items-center gap-1 shadow-md shadow-emerald-500/25 transition-all shrink-0"
            >
              <CheckCircle2 className="w-3.5 h-3.5 stroke-[2.5]" />
              <span>Termina</span>
            </button>

            <button
              type="button"
              onClick={() => setShowDiscardConfirm(true)}
              className="p-1.5 text-zinc-400 hover:text-red-400 rounded-xl hover:bg-zinc-800 shrink-0 transition-colors"
              title="Annulla sessione"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Row 2: Bluetooth Chest Strap Status Bar (Single line, perfectly centered) */}
        <div
          onClick={() => setShowHeartRateModal(true)}
          className={`px-3 py-2 rounded-2xl border flex items-center justify-between cursor-pointer transition-all ${
            isHrConnected
              ? 'bg-zinc-950/80 border-rose-500/40 hover:border-rose-500/60'
              : 'bg-zinc-950/40 border-zinc-800 hover:border-zinc-700'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <div
              className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 ${
                isHrConnected ? 'bg-rose-500/20 text-rose-400' : 'bg-zinc-800 text-zinc-400'
              }`}
            >
              <Bluetooth className="w-3.5 h-3.5" />
            </div>
            <div className="text-left truncate">
              <span className="text-xs font-bold text-white block truncate">
                {isHrConnected
                  ? deviceName || 'Fascia Cardio'
                  : hrConnectionStatus === 'reconnecting'
                  ? `Riconnessione: ${deviceName || 'Fascia Cardio'}...`
                  : isHrConnecting
                  ? 'Connessione BLE in corso...'
                  : canHrReconnect
                  ? `${deviceName || 'Fascia Cardio'} · Interrotta`
                  : 'Fascia Cardio non connessa'}
              </span>
              <span className="text-[10px] text-zinc-400 block truncate">
                {isHrConnected
                  ? 'Tocca per dettagli o disconnessione'
                  : canHrReconnect
                  ? 'Tocca Riconnetti o apri dettagli'
                  : 'Tocca per connettere via Bluetooth'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 ml-2">
            {isHrConnected ? (
              <>
                {isHrSimulated && (
                  <span className="text-[9px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 font-mono font-bold uppercase border border-amber-500/30">
                    Demo
                  </span>
                )}
                {batteryLevel !== null && (
                  <span className="text-[10px] font-mono text-zinc-400 flex items-center gap-0.5">
                    <Battery className="w-3 h-3 text-emerald-400" />
                    {batteryLevel}%
                  </span>
                )}
                <span
                  className={`px-2 py-0.5 rounded-lg text-xs font-mono font-black border ${currentZone.badge}`}
                >
                  {currentBpm || '--'} BPM
                </span>
              </>
            ) : canHrReconnect ? (
              <button
                type="button"
                disabled={isHrConnecting}
                onClick={(e) => {
                  e.stopPropagation();
                  void reconnectHr();
                }}
                className="px-2.5 py-1 rounded-xl bg-amber-500/20 text-amber-300 border border-amber-500/40 text-[10px] font-bold disabled:opacity-50"
              >
                {isHrConnecting ? 'Riconnessione...' : 'Riconnetti'}
              </button>
            ) : (
              <span className="px-2.5 py-1 rounded-xl bg-rose-500/15 text-rose-400 border border-rose-500/30 text-[10px] font-bold">
                {isHrConnecting ? 'Connessione...' : 'Connetti'}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* 2. HERO CARD: WORKOUT TIMER & PROGRESS (ALWAYS AT THE TOP, RUNS AUTOMATICALLY) */}
      <div className="bg-zinc-900 border border-zinc-800 rounded-3xl p-4 shadow-xl space-y-3">
        {isIntervals ? (
          /* Interval Engine Display */
          <div className="space-y-3">
            {/* Phase Banner: SPRINT vs REST */}
            <div
              className={`p-3.5 rounded-2xl border text-center transition-all ${
                phase === 'work'
                  ? 'bg-gradient-to-r from-orange-500/25 via-amber-500/20 to-orange-500/25 border-orange-500/60 text-orange-200 shadow-lg shadow-orange-500/15'
                  : 'bg-gradient-to-r from-cyan-500/25 via-blue-500/20 to-cyan-500/25 border-cyan-500/60 text-cyan-200 shadow-lg shadow-cyan-500/15'
              }`}
            >
              <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider mb-1 gap-2">
                <span className="flex items-center gap-1.5 font-black truncate">
                  {phase === 'work' ? (
                    <Flame className="w-4 h-4 text-orange-400 fill-current animate-pulse shrink-0" />
                  ) : (
                    <Timer className="w-4 h-4 text-cyan-400 shrink-0" />
                  )}
                  <span className="truncate">{phase === 'work' ? 'SPRINT' : 'RECUPERO'}</span>
                </span>
                <span className="px-2.5 py-0.5 rounded-full bg-zinc-950/70 font-mono text-white text-[11px] font-bold border border-zinc-800 shrink-0">
                  Giro {currentRound}/{intervalConfig.rounds}
                </span>
              </div>

              {/* Huge countdown digits */}
              <div className="text-6xl sm:text-7xl font-black font-mono tracking-tight my-1 text-white text-center tabular-nums">
                {formatTime(phaseSecondsLeft)}
              </div>

              {/* Next phase preview & fast-forward */}
              <div className="flex items-center justify-between pt-2 border-t border-zinc-800/60 text-xs gap-2">
                <span className="text-zinc-300 text-[11px] truncate">
                  {phase === 'work'
                    ? `Poi recupero ${intervalConfig.restSec}s`
                    : currentRound < intervalConfig.rounds
                    ? `Poi giro ${currentRound + 1} · ${intervalConfig.workSec}s`
                    : 'Ultimo recupero'}
                </span>

                <button
                  type="button"
                  onClick={handleSkipPhase}
                  className="px-2.5 py-1 bg-zinc-800 hover:bg-zinc-700 text-zinc-200 rounded-lg font-bold text-[11px] flex items-center gap-1 transition-colors shrink-0"
                >
                  <span>Salta</span>
                  <FastForward className="w-3 h-3" />
                </button>
              </div>
            </div>

            {/* Total elapsed time for intervals */}
            <div className="flex items-center justify-between px-2 text-xs font-semibold text-zinc-400">
              <span className="flex items-center gap-1">
                <Timer className="w-3.5 h-3.5 text-zinc-500" />
                Tempo totale
              </span>
              <span className="font-mono font-bold text-white text-sm tabular-nums">
                {formatTime(elapsedSec)}
              </span>
            </div>
          </div>
        ) : (
          /* Steady State Clock Display */
          <div className="space-y-2.5 text-center">
            <div className="flex items-center justify-between text-xs gap-2">
              <span className="font-bold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5 truncate">
                <Timer className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                Tempo Trascorso
              </span>
              <span className="font-mono font-bold text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-lg border border-emerald-500/20 shrink-0">
                Target {config.targetDurationMin || 20}m
              </span>
            </div>

            {/* Huge primary elapsed clock */}
            <div className="text-6xl sm:text-7xl font-black font-mono tracking-tight text-white py-1 tabular-nums">
              {formatTime(elapsedSec)}
            </div>

            {/* Target remaining */}
            <div className="text-xs text-zinc-400 tabular-nums">
              Rimanente:{' '}
              <span className="font-mono font-bold text-zinc-200">
                {formatTime(Math.max(0, targetTotalSec - elapsedSec))}
              </span>
            </div>

            {/* Progress bar */}
            <div className="w-full bg-zinc-800 rounded-full h-2 overflow-hidden">
              <div
                className="bg-gradient-to-r from-emerald-500 to-teal-400 h-full rounded-full transition-all duration-500"
                style={{ width: `${steadyProgressPercent}%` }}
              />
            </div>

            {/* Quick +/- 1 min buttons */}
            <div className="flex items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => setElapsedSec(s => Math.max(0, s - 60))}
                className="px-3 py-1 rounded-xl bg-zinc-800 hover:bg-zinc-750 text-zinc-300 text-xs font-semibold flex items-center gap-1"
              >
                <Minus className="w-3 h-3" />
                <span>1 min</span>
              </button>
              <button
                type="button"
                onClick={() => setElapsedSec(s => s + 60)}
                className="px-3 py-1 rounded-xl bg-zinc-800 hover:bg-zinc-750 text-zinc-300 text-xs font-semibold flex items-center gap-1"
              >
                <Plus className="w-3 h-3" />
                <span>1 min</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* 3. HEART RATE & 5 CARDIO ZONES HUD (PERFECTLY CENTERED & COMPACT) */}
      <div
        className={`bg-gradient-to-b ${currentZone.bgGlow} border-2 ${currentZone.border} rounded-3xl p-4 shadow-2xl relative transition-all duration-300`}
      >
        {/* Row: Title and Active Zone Pill */}
        <div className="flex items-center justify-between gap-2 mb-1">
          <div className="flex items-center gap-1.5 shrink-0">
            <Heart
              className={`w-5 h-5 ${
                currentBpm && currentBpm > 0
                  ? 'text-rose-500 fill-rose-500 animate-pulse'
                  : 'text-zinc-600'
              }`}
            />
            <span className="text-xs uppercase font-extrabold tracking-wider text-zinc-300">
              {isHrSimulated ? 'FC Demo' : 'FC Live'}
            </span>
          </div>

          {/* Active Zone Pill (Never oversized or overflowing) */}
          <div
            className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border shadow-sm transition-all truncate max-w-[190px] ${currentZone.badge}`}
          >
            {currentZone.short}
          </div>
        </div>

        {/* Huge Centered BPM Readout */}
        <div className="flex items-baseline justify-center gap-2 my-1 text-center">
          <span
            className={`text-6xl sm:text-7xl font-black font-mono tracking-tighter ${currentZone.text} transition-colors drop-shadow-md`}
          >
            {currentBpm && currentBpm > 0 ? currentBpm : '--'}
          </span>
          <span className="text-base font-bold text-zinc-400 uppercase tracking-wider">BPM</span>
        </div>

        {/* Detailed Zone Description Centered */}
        <div className="text-center text-xs font-semibold text-zinc-300 mb-2.5 truncate">
          {currentZone.label} ({currentZone.range})
        </div>

        {/* 5-Zone Horizontal Segmented Bar with Timers */}
        <div className="space-y-1.5 pt-2 border-t border-zinc-800/80">
          <div className="flex items-center justify-between text-[10px] font-bold text-zinc-400">
            <span>5 ZONE CARDIO</span>
            <span>TEMPO NELLE ZONE</span>
          </div>

          {/* Segmented bar */}
          <div className="grid grid-cols-5 gap-1.5 h-2.5">
            {HEART_RATE_ZONES.map(z => (
              <div
                key={z.key}
                className={`rounded-full transition-all ${
                  currentZone.key === z.key ? z.barActiveClass : z.barInactiveClass
                }`}
                title={`${z.label}: ${z.range}`}
              />
            ))}
          </div>

          {/* Zone time spent chips */}
          <div className="grid grid-cols-5 gap-1 text-center pt-0.5">
            {HEART_RATE_ZONES.map(z => (
              <div
                key={z.zone}
                className={`p-1 rounded-lg border ${
                  currentZone.key === z.key ? z.chipActiveClass : 'border-zinc-800 bg-zinc-950/60'
                }`}
              >
                <div className={`text-[9px] font-bold ${z.text}`}>{z.zone}</div>
                <div className="text-[10px] font-mono text-zinc-300">
                  {formatZoneSec(zoneBreakdown[z.breakdownKey])}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* 4. PERFORMANCE & CALORIC STRIP (Keytel calibrated with user profile) */}
        <div className="grid grid-cols-3 gap-2 mt-2.5 pt-2.5 border-t border-zinc-800/80 text-center">
          <div>
            <div className="text-[9px] text-zinc-400 uppercase font-semibold">FC Media</div>
            <div className="text-sm font-bold font-mono text-white">{avgBpm || '--'} bpm</div>
          </div>
          <div>
            <div className="text-[9px] text-zinc-400 uppercase font-semibold">FC Max</div>
            <div className="text-sm font-bold font-mono text-rose-400">{maxBpm || '--'} bpm</div>
          </div>
          <div>
            <div className="text-[9px] text-zinc-400 uppercase font-semibold flex items-center justify-center gap-0.5">
              <span>Calorie</span>
              {config.userProfile && (
                <span className="text-[8px] text-zinc-500">({config.userProfile.weightKg}kg)</span>
              )}
            </div>
            <div className="text-sm font-bold font-mono text-amber-400 flex items-center justify-center gap-0.5">
              <Flame className="w-3.5 h-3.5 text-amber-500 fill-current" />
              <span>{estimatedCalories} kcal</span>
            </div>
          </div>
        </div>
      </div>

      {/* Heart Rate Connection Modal */}
      <HeartRateModal isOpen={showHeartRateModal} onClose={() => setShowHeartRateModal(false)} />

      {/* Confirmation Finish Modal */}
      {showFinishConfirm && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-zinc-900 border border-zinc-800 rounded-3xl p-5 w-full max-w-sm text-center shadow-2xl space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-6 h-6 stroke-[2.5]" />
            </div>

            <div>
              <h3 className="text-base font-bold text-white">Terminare la Seduta Cardio?</h3>
              <p className="text-xs text-zinc-400 mt-1">
                Hai completato {formatTime(elapsedSec)} su {config.activityLabel} (
                {estimatedCalories} kcal). I dati della frequenza cardiaca, calorie e zone verranno
                salvati nello storico.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowFinishConfirm(false)}
                className="py-2.5 px-3 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs font-bold rounded-xl"
              >
                Continua
              </button>
              <button
                type="button"
                onClick={handleConfirmFinish}
                className="py-2.5 px-3 bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-xs font-black rounded-xl shadow-lg shadow-emerald-500/20"
              >
                Salva & Chiudi
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Discard Confirmation Modal */}
      {showDiscardConfirm && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-zinc-900 border border-zinc-800 rounded-3xl p-5 w-full max-w-sm text-center shadow-2xl space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-red-500/20 text-red-400 border border-red-500/30 flex items-center justify-center mx-auto">
              <X className="w-6 h-6" />
            </div>

            <div>
              <h3 className="text-base font-bold text-white">Annullare questo allenamento?</h3>
              <p className="text-xs text-zinc-400 mt-1">
                La sessione corrente verrà cancellata senza essere registrata nello storico.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowDiscardConfirm(false)}
                className="py-2.5 px-3 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs font-bold rounded-xl"
              >
                Indietro
              </button>
              <button
                type="button"
                onClick={() => {
                  discardActiveWorkout();
                  resetSessionData();
                  setShowDiscardConfirm(false);
                }}
                className="py-2.5 px-3 bg-red-500 hover:bg-red-400 text-white text-xs font-bold rounded-xl"
              >
                Elimina Sessione
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
