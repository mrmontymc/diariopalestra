import React, { useState, useEffect } from 'react';
import { useWorkout } from '../context/WorkoutContext';
import { useHeartRate } from '../context/HeartRateContext';
import {
  ActiveCardioBlockState,
  CardioMode,
  CardioResultLog
} from '../types/workout';
import {
  CARDIO_ACTIVITY_OPTIONS,
  appendActiveInterval,
  calculateCardioCalories,
  closeActiveIntervals,
  filterHeartRateSamplesToIntervals,
  isLiveCardioTargetCompleted
} from '../utils/calorieCalculator';
import { EditableNumberInput } from './EditableNumberInput';
import {
  Activity,
  CheckCircle2,
  Clock,
  Flame,
  Heart,
  Pause,
  Play,
  Plus,
  Minus,
  RotateCcw,
  Timer,
  Trash2,
  ArrowLeft,
  FastForward,
  Sparkles
} from 'lucide-react';
import { playShortBeep, playTimerFinishBeep } from '../utils/audio';

interface WorkoutCardioSectionProps {
  cardioLog?: CardioResultLog;
  cardioLiveState?: ActiveCardioBlockState;
  onSaveManualCardio: (log: CardioResultLog) => void;
  onUpdateCardioLog: (updater: (curr: CardioResultLog) => CardioResultLog) => void;
  onRemoveCardio: () => void;
  onStartLiveCardio: (state: ActiveCardioBlockState) => void;
  onUpdateLiveCardio: (updater: (curr: ActiveCardioBlockState) => ActiveCardioBlockState) => void;
  onCancelLiveCardio: () => void;
  onCompleteLiveCardio: () => void;
  onOpenHeartRateModal: () => void;
}

type CardioSetupStage = 'choice' | 'manual' | 'live_setup';

const formatClock = (totalSeconds: number) => {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
};

export const WorkoutCardioSection: React.FC<WorkoutCardioSectionProps> = ({
  cardioLog,
  cardioLiveState,
  onSaveManualCardio,
  onUpdateCardioLog,
  onRemoveCardio,
  onStartLiveCardio,
  onUpdateLiveCardio,
  onCancelLiveCardio,
  onCompleteLiveCardio,
  onOpenHeartRateModal
}) => {
  const { userProfile } = useWorkout();
  const {
    isConnected: isHrConnected,
    isSimulated: isHrSimulated,
    currentBpm,
    avgBpm,
    samples: hrSamples
  } = useHeartRate();

  const [setupStage, setSetupStage] = useState<CardioSetupStage>('choice');

  // Shared form inputs for Manual Entry & Live Setup
  const [equipment, setEquipment] = useState<string>('vogatore');
  const [manualDurationMin, setManualDurationMin] = useState<number>(20);
  const [manualDistanceMeters, setManualDistanceMeters] = useState<number>(0);
  const [manualCaloriesKcal, setManualCaloriesKcal] = useState<number>(0);
  const [manualUseAutoKcal, setManualUseAutoKcal] = useState<boolean>(true);
  const [manualNotes, setManualNotes] = useState<string>('');

  // Live setup inputs
  const [liveMode, setLiveMode] = useState<CardioMode>('steady');
  const [liveDurationMin, setLiveDurationMin] = useState<number>(20);
  const [intervalRounds, setIntervalRounds] = useState<number>(8);
  const [workSec, setWorkSec] = useState<number>(20);
  const [restSec, setRestSec] = useState<number>(10);

  // Reset sub-stage when cardio is removed externally
  useEffect(() => {
    if (!cardioLog && !cardioLiveState) {
      setSetupStage(curr => curr);
    }
  }, [cardioLog, cardioLiveState]);

  const effectiveBpm =
    !isHrSimulated && isHrConnected ? currentBpm || avgBpm || undefined : undefined;
  const autoEstimatedManualKcal = calculateCardioCalories(
    manualDurationMin * 60,
    effectiveBpm,
    equipment,
    userProfile
  );

  // ============================================================================
  // STATE A: LIVE DETECTION IN PROGRESS (RUNNING / PAUSED / COMPLETED)
  // ============================================================================
  if (cardioLiveState) {
    const actObj =
      CARDIO_ACTIVITY_OPTIONS.find(a => a.id === cardioLiveState.equipment) ||
      CARDIO_ACTIVITY_OPTIONS[0];
    const isIntervals = cardioLiveState.mode === 'intervals';
    const isRunning = cardioLiveState.status === 'running';
    const isCompleted = cardioLiveState.status === 'completed';

    const targetTotalSec = Math.max(60, cardioLiveState.targetDurationSec);
    const remainingSec = Math.max(0, targetTotalSec - cardioLiveState.elapsedSec);
    const progressPct = Math.min(100, Math.round((cardioLiveState.elapsedSec / targetTotalSec) * 100));
    const targetReached = isLiveCardioTargetCompleted(cardioLiveState);

    const isolatedCardioSamples =
      !isHrSimulated && cardioLiveState.activeIntervals?.length
        ? filterHeartRateSamplesToIntervals(hrSamples, cardioLiveState.activeIntervals)
        : [];
    const isolatedCardioBpm =
      isolatedCardioSamples.length >= 2
        ? Math.round(
            isolatedCardioSamples.reduce((sum, s) => sum + s.bpm, 0) /
              isolatedCardioSamples.length
          )
        : !cardioLiveState.activeIntervals?.length
        ? effectiveBpm
        : undefined;

    const liveKcal =
      cardioLiveState.caloriesKcal > 0
        ? cardioLiveState.caloriesKcal
        : calculateCardioCalories(
            cardioLiveState.elapsedSec,
            isolatedCardioBpm,
            cardioLiveState.equipment,
            userProfile
          );

    const handleTogglePause = () => {
      playShortBeep(620, 0.05);
      const nowMs = Date.now();
      onUpdateLiveCardio(curr => {
        if (curr.status === 'running') {
          return {
            ...curr,
            status: 'paused',
            lastResumedAt: undefined,
            activeIntervals: closeActiveIntervals(curr.activeIntervals, nowMs)
          };
        }
        return {
          ...curr,
          status: 'running',
          lastResumedAt: nowMs,
          startedAtMs: curr.startedAtMs ?? nowMs,
          activeIntervals: appendActiveInterval(curr.activeIntervals, nowMs)
        };
      });
    };

    const handleSkipIntervalPhase = () => {
      if (!isIntervals || !cardioLiveState.intervals) return;
      playShortBeep(780, 0.1);
      const nowMs = Date.now();
      onUpdateLiveCardio(curr => {
        const cfg = curr.intervals!;
        const curPhase = curr.phase || 'work';
        const curRound = curr.currentRound || 1;
        if (curPhase === 'work') {
          return {
            ...curr,
            phase: 'rest',
            phaseSecondsLeft: cfg.restSec
          };
        }
        if (curRound >= cfg.rounds) {
          playTimerFinishBeep();
          return {
            ...curr,
            status: 'completed',
            phaseSecondsLeft: 0,
            activeIntervals: closeActiveIntervals(curr.activeIntervals, nowMs)
          };
        }
        return {
          ...curr,
          currentRound: curRound + 1,
          phase: 'work',
          phaseSecondsLeft: cfg.workSec
        };
      });
    };

    return (
      <div className="space-y-3 animate-in fade-in duration-150 w-full">
        <div className="bg-zinc-900 border border-cyan-500/35 rounded-3xl p-4 shadow-xl space-y-3.5 w-full">
          {/* Header Row */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-cyan-500/15 text-cyan-400 flex items-center justify-center shrink-0 text-lg">
                <span>{actObj.icon}</span>
              </div>
              <div className="min-w-0">
                <div className="text-[10px] font-bold uppercase tracking-wider text-cyan-400 truncate">
                  {isCompleted
                    ? 'Rilevazione Completata'
                    : isRunning
                    ? 'Rilevazione Cardio Live'
                    : 'Rilevazione in Pausa'}
                </div>
                <h3 className="text-sm font-bold text-white truncate">{actObj.label}</h3>
              </div>
            </div>

            <button
              type="button"
              onClick={onOpenHeartRateModal}
              className={`h-8 px-2.5 rounded-xl border text-xs font-semibold flex items-center gap-1.5 shrink-0 whitespace-nowrap transition-colors ${
                isHrConnected
                  ? 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                  : 'bg-zinc-800 hover:bg-zinc-700 border-zinc-700 text-zinc-300'
              }`}
            >
              <Heart className={`w-3.5 h-3.5 ${isHrConnected && currentBpm ? 'fill-rose-500 text-rose-500' : ''}`} />
              <span className="font-mono tabular-nums">
                {isHrConnected ? `${currentBpm ?? '--'} BPM` : 'Connetti FC'}
              </span>
            </button>
          </div>

          {/* Timer Face */}
          {isIntervals && cardioLiveState.intervals ? (
            <div
              className={`p-3.5 rounded-2xl border text-center space-y-2 ${
                cardioLiveState.phase === 'rest'
                  ? 'bg-cyan-500/15 border-cyan-500/45'
                  : 'bg-orange-500/15 border-orange-500/45'
              }`}
            >
              <div className="flex items-center justify-between text-xs font-bold">
                <span className={cardioLiveState.phase === 'rest' ? 'text-cyan-300' : 'text-orange-300'}>
                  {isCompleted
                    ? 'INTERVALLI COMPLETATI'
                    : cardioLiveState.phase === 'rest'
                    ? 'RECUPERO'
                    : 'SPRINT / LAVORO'}
                </span>
                <span className="font-mono text-white tabular-nums">
                  Giro {cardioLiveState.currentRound || 1}/{cardioLiveState.intervals.rounds}
                </span>
              </div>

              <div className="text-5xl font-black font-mono tabular-nums text-white tracking-tight">
                {formatClock(cardioLiveState.phaseSecondsLeft ?? 0)}
              </div>

              <div className="flex items-center justify-between text-xs pt-1 border-t border-zinc-800/60">
                <span className="text-zinc-400 font-mono tabular-nums">
                  Totale: {formatClock(cardioLiveState.elapsedSec)}
                </span>
                {!isCompleted && (
                  <button
                    type="button"
                    onClick={handleSkipIntervalPhase}
                    className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-[11px] font-semibold flex items-center gap-1"
                  >
                    <span>Salta fase</span>
                    <FastForward className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="bg-zinc-950/70 border border-zinc-800/90 rounded-2xl p-4 text-center space-y-2.5">
              <div className="flex items-center justify-between text-[11px] text-zinc-400">
                <span>Tempo trascorso: <strong className="text-white font-mono tabular-nums">{formatClock(cardioLiveState.elapsedSec)}</strong></span>
                <span className="font-mono text-cyan-400 tabular-nums">
                  Target {Math.round(targetTotalSec / 60)} min
                </span>
              </div>

              <div className="text-5xl font-black font-mono tabular-nums text-white tracking-tight py-1">
                {isCompleted ? '00:00' : formatClock(remainingSec)}
              </div>

              <div className="text-[11px] text-zinc-400">
                {isCompleted
                  ? 'Tempo stabilito raggiunto!'
                  : `Rimanente (${progressPct}%)`}
              </div>

              <div className="w-full h-2 bg-zinc-800 rounded-full overflow-hidden">
                <div
                  className="h-full bg-emerald-500 rounded-full transition-all duration-500"
                  style={{ width: `${progressPct}%` }}
                />
              </div>

              {!isCompleted && (
                <div className="flex items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateLiveCardio(curr => ({
                        ...curr,
                        targetDurationSec: Math.max(60, curr.targetDurationSec - 60)
                      }))
                    }
                    className="h-8 px-2.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs font-semibold flex items-center gap-1"
                  >
                    <Minus className="w-3 h-3" />
                    <span>1 min</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateLiveCardio(curr => ({
                        ...curr,
                        targetDurationSec: Math.min(10800, curr.targetDurationSec + 60)
                      }))
                    }
                    className="h-8 px-2.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs font-semibold flex items-center gap-1"
                  >
                    <Plus className="w-3 h-3" />
                    <span>1 min</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Real-time Calories & Distance */}
          <div className="grid grid-cols-2 gap-2.5">
            <div className="bg-zinc-950/60 border border-zinc-800 rounded-2xl p-2.5 text-center">
              <div className="text-[10px] font-semibold text-zinc-400 uppercase">Calorie Stimate</div>
              <div className="text-lg font-bold font-mono tabular-nums text-amber-400 flex items-center justify-center gap-1 mt-0.5">
                <Flame className="w-4 h-4 text-amber-400 fill-current shrink-0" />
                <span>{liveKcal} kcal</span>
              </div>
            </div>

            <div className="bg-zinc-950/60 border border-zinc-800 rounded-2xl p-2.5 text-center">
              <label className="block text-[10px] font-semibold text-zinc-400 uppercase mb-0.5">
                Metri (opz.)
              </label>
              <EditableNumberInput
                min={0}
                max={50000}
                allowEmptyZero={true}
                placeholder="0"
                value={cardioLiveState.distanceMeters || 0}
                onChange={val =>
                  onUpdateLiveCardio(curr => ({ ...curr, distanceMeters: val }))
                }
                ariaLabel="Distanza percorsa in metri"
                className="w-full bg-zinc-900 border border-zinc-700 rounded-xl py-0.5 text-center font-mono font-bold text-sm text-cyan-300 focus:outline-none focus:border-cyan-500"
              />
            </div>
          </div>

          {/* Primary Controls */}
          <div className="flex items-center gap-2">
            {!isCompleted && (
              <button
                type="button"
                onClick={handleTogglePause}
                className="h-11 px-4 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-100 font-semibold text-xs flex items-center justify-center gap-1.5 border border-zinc-700 shrink-0 transition-colors"
              >
                {isRunning ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 fill-current" />}
                <span>{isRunning ? 'Pausa' : 'Riprendi'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={onCompleteLiveCardio}
              className="flex-1 h-11 px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-bold text-xs flex items-center justify-center gap-1.5 shadow-md shadow-emerald-500/20 transition-all"
            >
              <CheckCircle2 className="w-4 h-4 stroke-[2.5] shrink-0" />
              <span className="truncate">
                {targetReached ? 'Completa & Registra' : 'Salva Parziale & Chiudi'}
              </span>
            </button>

            <button
              type="button"
              onClick={onCancelLiveCardio}
              className="w-11 h-11 rounded-xl bg-zinc-800/80 hover:bg-red-500/15 text-zinc-400 hover:text-red-400 border border-zinc-700/70 flex items-center justify-center shrink-0 transition-colors"
              title="Annulla rilevazione"
              aria-label="Annulla rilevazione"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ============================================================================
  // STATE B: CARDIO ALREADY LOGGED / SCHEDULED ON THIS WORKOUT
  // ============================================================================
  if (cardioLog) {
    const actObj =
      CARDIO_ACTIVITY_OPTIONS.find(a => a.id === cardioLog.equipment) || CARDIO_ACTIVITY_OPTIONS[0];
    const autoKcalForLog = calculateCardioCalories(
      (cardioLog.durationMin || 0) * 60,
      effectiveBpm,
      cardioLog.equipment,
      userProfile
    );

    const handleLaunchLiveFromExisting = () => {
      const targetMins = Math.max(1, cardioLog.durationMin || 20);
      const nowMs = Date.now();
      onStartLiveCardio({
        status: 'running',
        equipment: cardioLog.equipment || 'vogatore',
        mode: 'steady',
        targetDurationSec: targetMins * 60,
        elapsedSec: 0,
        lastResumedAt: nowMs,
        startedAtMs: nowMs,
        activeIntervals: [{ startMs: nowMs }],
        caloriesKcal: 0,
        distanceMeters: cardioLog.distanceMeters || 0
      });
    };

    const isPlanned = cardioLog.executionStatus === 'planned';
    const isStarted = cardioLog.executionStatus === 'started';

    return (
      <div className="space-y-3 animate-in fade-in duration-150 w-full">
        <div className="bg-zinc-900 border border-cyan-500/35 rounded-3xl p-4 shadow-xl space-y-3.5 w-full">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-cyan-500/15 text-cyan-400 flex items-center justify-center shrink-0 text-lg">
                <span>{actObj.icon}</span>
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-cyan-400">
                    Cardio Aerobico
                  </span>
                  <span
                    className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md border ${
                      isPlanned
                        ? 'bg-zinc-800 border-zinc-700 text-zinc-400'
                        : isStarted
                        ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                        : 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                    }`}
                  >
                    {isPlanned
                      ? 'Pianificato'
                      : isStarted
                      ? 'Parziale / Avviato'
                      : 'Completato'}
                  </span>
                </div>
                <h3 className="text-sm font-bold text-white truncate">{actObj.label}</h3>
              </div>
            </div>

            <select
              value={cardioLog.equipment}
              onChange={e =>
                onUpdateCardioLog(curr => ({ ...curr, equipment: e.target.value }))
              }
              className="bg-zinc-800 border border-zinc-700 text-zinc-200 text-xs rounded-xl px-2.5 py-1.5 focus:outline-none focus:border-cyan-500 shrink-0"
            >
              {CARDIO_ACTIVITY_OPTIONS.map(opt => (
                <option key={opt.id} value={opt.id}>
                  {opt.icon} {opt.label}
                </option>
              ))}
            </select>
          </div>

          {/* 3 Cardio Metrics */}
          <div className="grid grid-cols-3 gap-2">
            <div className="bg-zinc-950/60 border border-zinc-800 rounded-2xl p-2.5 text-center min-w-0">
              <label className="block text-[9px] font-bold text-zinc-400 uppercase mb-1 truncate">
                Tempo (min)
              </label>
              <EditableNumberInput
                min={0}
                max={300}
                allowEmptyZero={true}
                placeholder="0"
                value={cardioLog.durationMin || 0}
                onChange={val => onUpdateCardioLog(curr => ({ ...curr, durationMin: val }))}
                ariaLabel="Tempo cardio in minuti"
                className="w-full bg-zinc-900 border border-zinc-700 rounded-xl py-1 text-center font-mono font-bold text-sm text-cyan-300 focus:outline-none focus:border-cyan-500"
              />
            </div>

            <div className="bg-zinc-950/60 border border-zinc-800 rounded-2xl p-2.5 text-center min-w-0">
              <label className="block text-[9px] font-bold text-zinc-400 uppercase mb-1 truncate">
                Calorie (kcal)
              </label>
              <EditableNumberInput
                min={0}
                max={3000}
                allowEmptyZero={true}
                placeholder={String(autoKcalForLog)}
                value={cardioLog.caloriesKcal || 0}
                onChange={val => onUpdateCardioLog(curr => ({ ...curr, caloriesKcal: val }))}
                ariaLabel="Calorie cardio"
                className="w-full bg-zinc-900 border border-zinc-700 rounded-xl py-1 text-center font-mono font-bold text-sm text-amber-300 focus:outline-none focus:border-amber-500"
              />
            </div>

            <div className="bg-zinc-950/60 border border-zinc-800 rounded-2xl p-2.5 text-center min-w-0">
              <label className="block text-[9px] font-bold text-zinc-400 uppercase mb-1 truncate">
                Metri
              </label>
              <EditableNumberInput
                min={0}
                max={50000}
                allowEmptyZero={true}
                placeholder="0"
                value={cardioLog.distanceMeters || 0}
                onChange={val => onUpdateCardioLog(curr => ({ ...curr, distanceMeters: val }))}
                ariaLabel="Distanza cardio in metri"
                className="w-full bg-zinc-900 border border-zinc-700 rounded-xl py-1 text-center font-mono font-bold text-sm text-emerald-300 focus:outline-none focus:border-emerald-500"
              />
            </div>
          </div>

          {/* Smart Auto-Calorie Hint when kcal is 0 */}
          {(!cardioLog.caloriesKcal || cardioLog.caloriesKcal === 0) && autoKcalForLog > 0 && (
            <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-500/25 text-xs">
              <span className="text-amber-200 truncate">
                Stima automatica ({userProfile.weightKg}kg{effectiveBpm ? ` · ${effectiveBpm} BPM` : ''}):{' '}
                <strong className="font-mono">~{autoKcalForLog} kcal</strong>
              </span>
              <button
                type="button"
                onClick={() =>
                  onUpdateCardioLog(curr => ({ ...curr, caloriesKcal: autoKcalForLog }))
                }
                className="px-2 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 text-[11px] font-semibold shrink-0"
              >
                Applica
              </button>
            </div>
          )}

          <div>
            <input
              type="text"
              placeholder="Passo medio / sensazioni cardio..."
              value={cardioLog.sensations || ''}
              onChange={e => onUpdateCardioLog(curr => ({ ...curr, sensations: e.target.value }))}
              className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-500"
            />
          </div>

          {/* Actions: Launch Live Timer for Scheduled Cardio, Mark Completed, or Remove */}
          <div className="flex items-center gap-2 pt-1 border-t border-zinc-800/70 flex-wrap">
            <button
              type="button"
              onClick={handleLaunchLiveFromExisting}
              className="flex-1 min-w-[160px] h-10 px-3 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-cyan-300 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
            >
              <Play className="w-3.5 h-3.5 fill-current shrink-0" />
              <span className="truncate">
                Avvia rilevazione live ({Math.max(1, cardioLog.durationMin || 20)}')
              </span>
            </button>

            {(isPlanned || isStarted) && (cardioLog.durationMin || 0) > 0 && (
              <button
                type="button"
                onClick={() =>
                  onUpdateCardioLog(curr => ({
                    ...curr,
                    caloriesKcal:
                      curr.caloriesKcal && curr.caloriesKcal > 0
                        ? curr.caloriesKcal
                        : autoKcalForLog,
                    executionStatus: 'completed'
                  }))
                }
                className="h-10 px-3 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 text-xs font-semibold flex items-center justify-center gap-1.5 shrink-0 transition-colors"
                title="Segna questo blocco cardio come già svolto"
              >
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span>Segna svolta</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setSetupStage('choice');
                onRemoveCardio();
              }}
              className="h-10 px-3 rounded-xl bg-zinc-800 hover:bg-red-500/15 text-zinc-400 hover:text-red-400 border border-zinc-700/70 text-xs font-semibold flex items-center justify-center gap-1 shrink-0 transition-colors"
              title="Rimuovi blocco cardio"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Cambia</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ============================================================================
  // STATE C: NO CARDIO SET YET -> 2-WAY CHOICE / MANUAL / LIVE SETUP
  // ============================================================================
  if (setupStage === 'manual') {
    const selectedAct =
      CARDIO_ACTIVITY_OPTIONS.find(a => a.id === equipment) || CARDIO_ACTIVITY_OPTIONS[0];
    const resolvedKcal = manualUseAutoKcal ? autoEstimatedManualKcal : manualCaloriesKcal;

    return (
      <div className="bg-zinc-900 border border-zinc-800 rounded-3xl p-4 space-y-4 w-full animate-in fade-in duration-150">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setSetupStage('choice')}
            className="h-9 px-2.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs font-semibold flex items-center gap-1 shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Indietro</span>
          </button>
          <span className="text-xs font-bold text-cyan-400 truncate">
            Attività Cardio Già Svolta
          </span>
        </div>

        {/* Equipment Grid */}
        <div className="space-y-1.5">
          <label className="block text-[11px] font-semibold text-zinc-400">
            Attrezzo / Attività · <span className="text-white">{selectedAct.label}</span>
          </label>
          <div className="grid grid-cols-4 gap-1.5">
            {CARDIO_ACTIVITY_OPTIONS.map(act => {
              const active = equipment === act.id;
              return (
                <button
                  key={act.id}
                  type="button"
                  onClick={() => setEquipment(act.id)}
                  className={`p-2 rounded-xl border text-center transition-all ${
                    active
                      ? 'bg-cyan-500/15 border-cyan-500 text-white'
                      : 'bg-zinc-950/60 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <div className="text-lg leading-none mb-1">{act.icon}</div>
                  <div className="text-[10px] font-semibold truncate">{act.label.split(' ')[0]}</div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Duration + Presets */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <label className="text-xs font-semibold text-zinc-300">Durata svolta (min)</label>
            <EditableNumberInput
              min={1}
              max={300}
              fallbackValue={20}
              value={manualDurationMin}
              onChange={val => setManualDurationMin(val)}
              ariaLabel="Durata svolta in minuti"
              className="w-20 h-9 bg-zinc-950 border border-zinc-700 rounded-xl text-center font-mono font-bold text-sm text-cyan-300 focus:outline-none focus:border-cyan-500"
            />
          </div>
          <div className="grid grid-cols-5 gap-1.5">
            {[10, 15, 20, 30, 45].map(m => (
              <button
                key={m}
                type="button"
                onClick={() => setManualDurationMin(m)}
                className={`h-8 rounded-xl text-xs font-bold border transition-colors ${
                  manualDurationMin === m
                    ? 'bg-emerald-500 text-zinc-950 border-emerald-400'
                    : 'bg-zinc-950/70 text-zinc-300 border-zinc-800 hover:border-zinc-700'
                }`}
              >
                {m}'
              </button>
            ))}
          </div>
        </div>

        {/* Distance & Calories */}
        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className="block text-[11px] font-medium text-zinc-400 mb-1">
              Metri (opzionale)
            </label>
            <EditableNumberInput
              min={0}
              max={50000}
              allowEmptyZero={true}
              placeholder="0"
              value={manualDistanceMeters}
              onChange={val => setManualDistanceMeters(val)}
              ariaLabel="Distanza in metri"
              className="w-full h-10 bg-zinc-950 border border-zinc-800 rounded-xl px-3 text-center font-mono font-bold text-sm text-white focus:outline-none focus:border-cyan-500"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-[11px] font-medium text-zinc-400">Calorie (kcal)</label>
              <button
                type="button"
                onClick={() => setManualUseAutoKcal(v => !v)}
                className="text-[10px] font-semibold text-amber-400 hover:text-amber-300 flex items-center gap-0.5"
              >
                <Sparkles className="w-2.5 h-2.5" />
                <span>{manualUseAutoKcal ? 'Manuale' : 'Auto'}</span>
              </button>
            </div>
            {manualUseAutoKcal ? (
              <div className="h-10 bg-zinc-950/80 border border-amber-500/35 rounded-xl px-3 flex items-center justify-center font-mono font-bold text-sm text-amber-400 tabular-nums">
                ~{autoEstimatedManualKcal} kcal
              </div>
            ) : (
              <EditableNumberInput
                min={0}
                max={3000}
                allowEmptyZero={true}
                placeholder={String(autoEstimatedManualKcal)}
                value={manualCaloriesKcal}
                onChange={val => setManualCaloriesKcal(val)}
                ariaLabel="Calorie svolte"
                className="w-full h-10 bg-zinc-950 border border-zinc-800 rounded-xl px-3 text-center font-mono font-bold text-sm text-amber-300 focus:outline-none focus:border-amber-500"
              />
            )}
          </div>
        </div>

        <input
          type="text"
          placeholder="Note o passo medio (opzionale)..."
          value={manualNotes}
          onChange={e => setManualNotes(e.target.value)}
          className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-500"
        />

        <button
          type="button"
          onClick={() => {
            onSaveManualCardio({
              equipment,
              durationMin: Math.max(1, manualDurationMin),
              distanceMeters: manualDistanceMeters > 0 ? manualDistanceMeters : undefined,
              caloriesKcal: Math.max(0, resolvedKcal),
              sensations: manualNotes.trim() || `Attività ${selectedAct.label} registrata`,
              mode: 'steady'
            });
          }}
          className="w-full h-11 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-bold text-xs uppercase tracking-wider flex items-center justify-center gap-1.5 shadow-md shadow-emerald-500/20 transition-all"
        >
          <CheckCircle2 className="w-4 h-4 stroke-[2.5]" />
          <span>Salva Attività Svolta</span>
        </button>
      </div>
    );
  }

  if (setupStage === 'live_setup') {
    const selectedAct =
      CARDIO_ACTIVITY_OPTIONS.find(a => a.id === equipment) || CARDIO_ACTIVITY_OPTIONS[0];
    const totalIntervalSec = intervalRounds * (workSec + restSec);

    return (
      <div className="bg-zinc-900 border border-zinc-800 rounded-3xl p-4 space-y-4 w-full animate-in fade-in duration-150">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setSetupStage('choice')}
            className="h-9 px-2.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs font-semibold flex items-center gap-1 shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Indietro</span>
          </button>
          <span className="text-xs font-bold text-emerald-400 truncate">
            Nuova Rilevazione Cardio
          </span>
        </div>

        {/* Equipment Grid */}
        <div className="space-y-1.5">
          <label className="block text-[11px] font-semibold text-zinc-400">
            Attrezzo · <span className="text-white">{selectedAct.label}</span>
          </label>
          <div className="grid grid-cols-4 gap-1.5">
            {CARDIO_ACTIVITY_OPTIONS.map(act => {
              const active = equipment === act.id;
              return (
                <button
                  key={act.id}
                  type="button"
                  onClick={() => setEquipment(act.id)}
                  className={`p-2 rounded-xl border text-center transition-all ${
                    active
                      ? 'bg-emerald-500/15 border-emerald-500 text-white'
                      : 'bg-zinc-950/60 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <div className="text-lg leading-none mb-1">{act.icon}</div>
                  <div className="text-[10px] font-semibold truncate">{act.label.split(' ')[0]}</div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Steady vs Intervals Switch */}
        <div className="grid grid-cols-2 gap-1.5 bg-zinc-950 p-1 rounded-xl border border-zinc-800">
          <button
            type="button"
            onClick={() => setLiveMode('steady')}
            className={`h-9 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${
              liveMode === 'steady'
                ? 'bg-zinc-800 text-white shadow-sm'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Timer className="w-3.5 h-3.5 text-emerald-400" />
            <span>Tempo Stabilito</span>
          </button>
          <button
            type="button"
            onClick={() => setLiveMode('intervals')}
            className={`h-9 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${
              liveMode === 'intervals'
                ? 'bg-zinc-800 text-white shadow-sm'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Flame className="w-3.5 h-3.5 text-orange-400" />
            <span>Intervalli HIIT</span>
          </button>
        </div>

        {liveMode === 'steady' ? (
          <div className="space-y-2.5 bg-zinc-950/60 border border-zinc-800 rounded-2xl p-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-zinc-200">Durata da rilevare</span>
              <div className="flex items-center gap-1.5">
                <EditableNumberInput
                  min={1}
                  max={180}
                  fallbackValue={20}
                  value={liveDurationMin}
                  onChange={val => setLiveDurationMin(val)}
                  ariaLabel="Durata target minuti"
                  className="w-16 h-8 bg-zinc-900 border border-zinc-700 rounded-lg text-center font-mono font-bold text-sm text-emerald-400 focus:outline-none focus:border-emerald-500"
                />
                <span className="text-xs font-mono text-zinc-400">min</span>
              </div>
            </div>

            <div className="grid grid-cols-5 gap-1.5">
              {[10, 15, 20, 30, 45].map(m => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setLiveDurationMin(m)}
                  className={`h-8 rounded-xl text-xs font-bold border transition-colors ${
                    liveDurationMin === m
                      ? 'bg-emerald-500 text-zinc-950 border-emerald-400'
                      : 'bg-zinc-900 text-zinc-300 border-zinc-800 hover:border-zinc-700'
                  }`}
                >
                  {m}'
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="space-y-2.5 bg-zinc-950/60 border border-zinc-800 rounded-2xl p-3">
            <div className="grid grid-cols-3 gap-2 text-center">
              <div>
                <span className="text-[10px] text-zinc-400 block mb-1">Giri</span>
                <EditableNumberInput
                  min={1}
                  max={40}
                  fallbackValue={8}
                  value={intervalRounds}
                  onChange={val => setIntervalRounds(val)}
                  ariaLabel="Numero giri"
                  className="w-full h-9 bg-zinc-900 border border-zinc-700 rounded-xl text-center font-mono font-bold text-sm text-white"
                />
              </div>
              <div>
                <span className="text-[10px] text-amber-400 block mb-1">Lavoro (s)</span>
                <EditableNumberInput
                  min={5}
                  max={600}
                  fallbackValue={20}
                  value={workSec}
                  onChange={val => setWorkSec(val)}
                  ariaLabel="Secondi lavoro"
                  className="w-full h-9 bg-zinc-900 border border-zinc-700 rounded-xl text-center font-mono font-bold text-sm text-amber-400"
                />
              </div>
              <div>
                <span className="text-[10px] text-cyan-400 block mb-1">Rec. (s)</span>
                <EditableNumberInput
                  min={0}
                  max={600}
                  fallbackValue={10}
                  value={restSec}
                  onChange={val => setRestSec(val)}
                  ariaLabel="Secondi recupero"
                  className="w-full h-9 bg-zinc-900 border border-zinc-700 rounded-xl text-center font-mono font-bold text-sm text-cyan-400"
                />
              </div>
            </div>
            <div className="text-[11px] text-zinc-400 flex items-center justify-between pt-1 border-t border-zinc-800">
              <span>Durata totale intervalli:</span>
              <span className="font-mono font-bold text-orange-400 tabular-nums">
                {formatClock(totalIntervalSec)}
              </span>
            </div>
          </div>
        )}

        {/* Heart Rate Strap Quick Status */}
        <button
          type="button"
          onClick={onOpenHeartRateModal}
          className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-950/70 border border-zinc-800 hover:border-rose-500/40 flex items-center justify-between gap-2 text-xs transition-colors"
        >
          <span className="flex items-center gap-2 text-zinc-300 truncate">
            <Heart className={`w-3.5 h-3.5 shrink-0 ${isHrConnected ? 'fill-rose-500 text-rose-500' : 'text-rose-400'}`} />
            <span className="truncate">
              {isHrConnected
                ? `Fascia FC collegata · ${currentBpm ?? '--'} BPM`
                : 'Collega Fascia Cardio BLE (opzionale)'}
            </span>
          </span>
          <span className="text-[11px] font-semibold text-rose-400 shrink-0">
            {isHrConnected ? 'Attiva' : 'Connetti'}
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            playShortBeep(740, 0.08);
            const nowMs = Date.now();
            onStartLiveCardio({
              status: 'running',
              equipment,
              mode: liveMode,
              targetDurationSec:
                liveMode === 'steady'
                  ? Math.max(1, liveDurationMin) * 60
                  : Math.max(10, totalIntervalSec),
              elapsedSec: 0,
              lastResumedAt: nowMs,
              startedAtMs: nowMs,
              activeIntervals: [{ startMs: nowMs }],
              intervals:
                liveMode === 'intervals'
                  ? { rounds: intervalRounds, workSec, restSec }
                  : undefined,
              currentRound: liveMode === 'intervals' ? 1 : undefined,
              phase: liveMode === 'intervals' ? 'work' : undefined,
              phaseSecondsLeft: liveMode === 'intervals' ? workSec : undefined,
              caloriesKcal: 0
            });
          }}
          className="w-full h-11 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-bold text-xs uppercase tracking-wider flex items-center justify-center gap-2 shadow-md shadow-emerald-500/20 transition-all"
        >
          <Play className="w-4 h-4 fill-current" />
          <span>
            Avvia Rilevazione ({liveMode === 'steady' ? `${liveDurationMin}'` : formatClock(totalIntervalSec)})
          </span>
        </button>
      </div>
    );
  }

  // Default Choice View
  return (
    <div className="bg-zinc-900 border border-zinc-800 rounded-3xl p-5 space-y-4 w-full animate-in fade-in duration-150">
      <div className="text-center space-y-1">
        <div className="w-11 h-11 rounded-2xl bg-cyan-500/15 text-cyan-400 flex items-center justify-center mx-auto mb-2">
          <Activity className="w-5 h-5" />
        </div>
        <h3 className="text-base font-bold text-white">Aggiungi Attività Cardio</h3>
        <p className="text-xs text-zinc-400 leading-relaxed">
          Scegli se registrare una sessione già completata oppure avviare una rilevazione live per il tempo stabilito.
        </p>
      </div>

      <div className="space-y-2.5">
        <button
          type="button"
          onClick={() => setSetupStage('live_setup')}
          className="w-full p-3.5 rounded-2xl bg-emerald-500/15 hover:bg-emerald-500/20 border border-emerald-500/40 text-left flex items-center gap-3 transition-all active:scale-[0.99]"
        >
          <div className="w-10 h-10 rounded-xl bg-emerald-500 text-zinc-950 flex items-center justify-center shrink-0">
            <Timer className="w-5 h-5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-bold text-white truncate">
              Inizia nuova rilevazione
            </div>
            <div className="text-[11px] text-zinc-400 leading-snug">
              Cronometro per il tempo stabilito, fascia FC e calorie live
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setSetupStage('manual')}
          className="w-full p-3.5 rounded-2xl bg-cyan-500/15 hover:bg-cyan-500/20 border border-cyan-500/40 text-left flex items-center gap-3 transition-all active:scale-[0.99]"
        >
          <div className="w-10 h-10 rounded-xl bg-cyan-500/20 text-cyan-300 flex items-center justify-center shrink-0">
            <Clock className="w-5 h-5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-bold text-white truncate">
              Inserisci attività già svolta
            </div>
            <div className="text-[11px] text-zinc-400 leading-snug">
              Registra manualmente minuti, attrezzo, metri e calorie
            </div>
          </div>
        </button>
      </div>
    </div>
  );
};
