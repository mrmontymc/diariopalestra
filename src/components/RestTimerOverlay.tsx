import React, { useState, useEffect, useRef } from 'react';
import { useWorkout } from '../context/WorkoutContext';
import { useHeartRate } from '../context/HeartRateContext';
import { Timer, Play, Pause, Plus, Minus, Square, FastForward, Heart, Minimize2, CheckCircle2 } from 'lucide-react';

export const RestTimerOverlay: React.FC = () => {
  const { restTimer, pauseRestTimer, resumeRestTimer, addTimeRestTimer, stopRestTimer, startRestTimer } = useWorkout();
  const { isConnected: isHrConnected, currentBpm } = useHeartRate();

  const [isExpanded, setIsExpanded] = useState(false);
  const [justFinished, setJustFinished] = useState(false);
  const lastTimerKeyRef = useRef<string | undefined>(undefined);
  const wasRunningCountdownRef = useRef(false);

  const currentTimerKey =
    restTimer.timerId ?? (restTimer.startedAt !== undefined ? String(restTimer.startedAt) : undefined);

  // Auto-open full-focus rest overlay whenever a NEW rest timer starts with positive remaining time
  useEffect(() => {
    if (currentTimerKey && currentTimerKey !== lastTimerKeyRef.current && restTimer.secondsRemaining > 0) {
      lastTimerKeyRef.current = currentTimerKey;
      wasRunningCountdownRef.current = true;
      setJustFinished(false);
      setIsExpanded(true);
    } else if (!currentTimerKey && restTimer.secondsRemaining === 0) {
      lastTimerKeyRef.current = undefined;
    }
  }, [currentTimerKey, restTimer.secondsRemaining]);

  // Track active countdown and smoothly return to next round when rest hits 0 naturally
  useEffect(() => {
    if (restTimer.secondsRemaining > 0) {
      wasRunningCountdownRef.current = true;
      return;
    }

    if (restTimer.secondsRemaining === 0 && wasRunningCountdownRef.current) {
      wasRunningCountdownRef.current = false;
      if (isExpanded) {
        setJustFinished(true);
        const timeout = setTimeout(() => {
          setJustFinished(false);
          setIsExpanded(false);
        }, 1100);
        return () => clearTimeout(timeout);
      }
    }
  }, [restTimer.secondsRemaining, isExpanded]);

  if (restTimer.secondsRemaining <= 0 && !isExpanded && !justFinished) {
    return null;
  }

  const mins = Math.floor(restTimer.secondsRemaining / 60);
  const secs = restTimer.secondsRemaining % 60;
  const formattedTime = `${mins}:${secs < 10 ? '0' : ''}${secs}`;
  const progressPercent = restTimer.totalSeconds > 0
    ? ((restTimer.totalSeconds - restTimer.secondsRemaining) / restTimer.totalSeconds) * 100
    : 100;
  const isFinalSeconds = restTimer.secondsRemaining > 0 && restTimer.secondsRemaining <= 10;

  const handleSkipOrFinish = () => {
    wasRunningCountdownRef.current = false;
    setJustFinished(false);
    setIsExpanded(false);
    stopRestTimer();
  };

  return (
    <>
      {/* Compact Floating Mini Bar (always clears safe-area bottom navigation bar) */}
      {!isExpanded && restTimer.secondsRemaining > 0 && (
        <div
          className="fixed left-2.5 right-2.5 z-40 max-w-lg mx-auto animate-in fade-in slide-in-from-bottom-2 duration-150"
          style={{ bottom: 'calc(env(safe-area-inset-bottom, 0.75rem) + 4.1rem)' }}
        >
          <div
            onClick={() => setIsExpanded(true)}
            className="bg-zinc-900/95 backdrop-blur-xl border border-emerald-500/40 rounded-2xl p-2 sm:p-2.5 shadow-2xl flex items-center justify-between gap-1.5 cursor-pointer active:scale-99 transition-all hover:border-emerald-400 apple3d:bg-white/92 apple3d:backdrop-blur-2xl apple3d:border-emerald-500/45 apple3d:shadow-[0_14px_34px_-8px_rgba(15,23,42,0.18),0_3px_10px_-2px_rgba(15,23,42,0.08)]"
            title="Tocca per tornare al focus riposo"
          >
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <div className="relative w-9 h-9 flex items-center justify-center shrink-0">
                <svg className="w-9 h-9 -rotate-90">
                  <circle cx="18" cy="18" r="15" className="stroke-zinc-800 fill-none" strokeWidth="3" />
                  <circle
                    cx="18"
                    cy="18"
                    r="15"
                    className={`${isFinalSeconds ? 'stroke-amber-400' : 'stroke-emerald-400'} fill-none transition-all duration-300`}
                    strokeWidth="3"
                    strokeDasharray={94}
                    strokeDashoffset={94 - (94 * progressPercent) / 100}
                    strokeLinecap="round"
                  />
                </svg>
                <Timer className={`w-3.5 h-3.5 ${isFinalSeconds ? 'text-amber-400' : 'text-emerald-400'} absolute`} />
              </div>
              <div className="min-w-0">
                <div className="text-[10px] text-zinc-400 font-semibold tracking-wide uppercase truncate">
                  {restTimer.label || 'Recupero'}
                </div>
                <div className={`text-base font-black font-mono tracking-tight leading-none ${isFinalSeconds ? 'text-amber-300' : 'text-emerald-300'}`}>
                  {formattedTime}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0" onClick={e => e.stopPropagation()}>
              <button
                type="button"
                onClick={() => addTimeRestTimer(-15)}
                className="px-2 py-1.5 bg-zinc-800 hover:bg-zinc-700 rounded-xl text-[11px] font-mono font-bold text-amber-300 border border-zinc-700/60 flex items-center gap-0.5"
                aria-label="-15 secondi"
              >
                <Minus className="w-3 h-3 text-amber-400" />
                <span>15s</span>
              </button>

              <button
                type="button"
                onClick={() => addTimeRestTimer(15)}
                className="px-2 py-1.5 bg-zinc-800 hover:bg-zinc-700 rounded-xl text-[11px] font-mono font-bold text-emerald-300 border border-zinc-700/60 flex items-center gap-0.5"
                aria-label="+15 secondi"
              >
                <Plus className="w-3 h-3 text-emerald-400" />
                <span>15s</span>
              </button>

              {restTimer.isRunning ? (
                <button
                  type="button"
                  onClick={pauseRestTimer}
                  className="p-1.5 bg-zinc-800 hover:bg-zinc-700 rounded-xl text-zinc-300 border border-zinc-700/60"
                  aria-label="Pausa"
                >
                  <Pause className="w-3.5 h-3.5" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={resumeRestTimer}
                  className="p-1.5 bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-400 rounded-xl border border-emerald-500/40"
                  aria-label="Riprendi"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                </button>
              )}

              <button
                type="button"
                onClick={handleSkipOrFinish}
                className="px-2 py-1.5 bg-red-500/15 hover:bg-red-500/25 border border-red-500/30 text-red-400 rounded-xl text-[11px] font-bold flex items-center gap-1"
                aria-label="Salta riposo"
              >
                <Square className="w-3 h-3 fill-current" />
                <span className="hidden xs:inline">Stop</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* FULL-FOCUS REST SCREEN (Auto-opens on rest start, returns automatically to next round) */}
      {(isExpanded || justFinished) && (
        <div className="fixed inset-0 z-50 bg-zinc-950/96 backdrop-blur-xl flex flex-col items-center justify-center p-4 animate-in fade-in duration-150">
          <div className="bg-zinc-900 border border-zinc-800 rounded-3xl p-5 w-full max-w-sm text-center shadow-2xl relative space-y-4">
            {/* Top Bar: Rest Label & Minimize Option */}
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-black bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 uppercase tracking-wider truncate">
                <Timer className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{restTimer.label || 'Recupero'}</span>
              </span>

              {!justFinished && (
                <button
                  type="button"
                  onClick={() => setIsExpanded(false)}
                  className="p-2 text-zinc-400 hover:text-white rounded-xl bg-zinc-800/80 hover:bg-zinc-800 transition-colors shrink-0 flex items-center gap-1 text-[10px] font-bold"
                  aria-label="Riduci a barra"
                  title="Riduci e torna ai pesi"
                >
                  <Minimize2 className="w-3.5 h-3.5" />
                  <span>Riduci</span>
                </button>
              )}
            </div>

            {/* Hero Countdown Ring */}
            <div className="relative w-48 h-48 mx-auto flex items-center justify-center apple3d:rounded-full apple3d:bg-white/75 apple3d:shadow-[inset_0_3px_8px_rgba(15,23,42,0.07),0_12px_28px_-10px_rgba(15,23,42,0.12)] apple3d:p-1.5">
              <svg className="w-full h-full -rotate-90" viewBox="0 0 192 192">
                <circle
                  cx="96"
                  cy="96"
                  r="82"
                  className="stroke-zinc-800 fill-none"
                  strokeWidth="10"
                />
                <circle
                  cx="96"
                  cy="96"
                  r="82"
                  className={`${
                    justFinished
                      ? 'stroke-emerald-400'
                      : isFinalSeconds
                      ? 'stroke-amber-400'
                      : 'stroke-emerald-400'
                  } fill-none transition-all duration-300`}
                  strokeWidth="10"
                  strokeDasharray={515}
                  strokeDashoffset={justFinished ? 0 : 515 - (515 * progressPercent) / 100}
                  strokeLinecap="round"
                />
              </svg>

              <div className="absolute inset-0 flex flex-col items-center justify-center">
                {justFinished ? (
                  <>
                    <CheckCircle2 className="w-10 h-10 text-emerald-400 mb-1 animate-bounce" />
                    <div className="text-xl font-black text-emerald-300 uppercase tracking-wider">
                      Via!
                    </div>
                    <div className="text-[11px] text-zinc-400 font-medium">
                      Pronto per il prossimo giro
                    </div>
                  </>
                ) : (
                  <>
                    <div className={`text-5xl font-black font-mono tracking-tight tabular-nums ${isFinalSeconds ? 'text-amber-300 animate-pulse' : 'text-white'}`}>
                      {formattedTime}
                    </div>
                    <div className="text-[11px] text-zinc-400 font-mono mt-1">
                      Target: {restTimer.totalSeconds}s
                    </div>
                    {isHrConnected && (
                      <div className="mt-1.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-500/15 border border-rose-500/30 text-[11px] font-mono font-bold text-rose-300">
                        <Heart className="w-3 h-3 fill-rose-500 text-rose-500 animate-pulse" />
                        <span>{currentBpm ?? '--'} BPM</span>
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>

            {/* Next Round / Next Exercise Preview Card */}
            {restTimer.nextUp && (
              <div className="bg-zinc-950/85 border border-emerald-500/30 rounded-2xl p-3 text-left apple3d:bg-emerald-50/85 apple3d:border-emerald-500/30">
                <div className="text-[10px] font-black uppercase tracking-wider text-emerald-400 mb-0.5">
                  Prossimo Step
                </div>
                <div className="text-xs font-bold text-white leading-snug">
                  {restTimer.nextUp}
                </div>
              </div>
            )}

            {/* Quick Presets & +/- 15s Adjustments */}
            {!justFinished && (
              <>
                <div className="grid grid-cols-4 gap-1.5">
                  {[60, 90, 105, 120].map(s => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => startRestTimer(s, restTimer.label, restTimer.nextUp)}
                      className={`py-1.5 px-1 text-xs font-bold rounded-xl border transition-all ${
                        restTimer.totalSeconds === s && restTimer.isRunning
                          ? 'bg-emerald-500 text-zinc-950 border-emerald-400'
                          : 'bg-zinc-800/80 text-zinc-300 border-zinc-700 hover:bg-zinc-700'
                      }`}
                    >
                      {s}s
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => addTimeRestTimer(-15)}
                    className="py-2.5 px-2 bg-zinc-800/90 hover:bg-zinc-700 active:scale-95 text-amber-300 border border-amber-500/30 rounded-2xl text-xs font-black flex items-center justify-center gap-1 transition-all"
                  >
                    <Minus className="w-3.5 h-3.5 text-amber-400" />
                    <span>15s</span>
                  </button>

                  {restTimer.isRunning ? (
                    <button
                      type="button"
                      onClick={pauseRestTimer}
                      className="py-2.5 px-2 bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-700 rounded-2xl text-xs font-bold flex items-center justify-center gap-1 transition-colors"
                    >
                      <Pause className="w-3.5 h-3.5" />
                      <span>Pausa</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={resumeRestTimer}
                      className="py-2.5 px-2 bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 font-black border border-emerald-500/40 rounded-2xl text-xs flex items-center justify-center gap-1 transition-all"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      <span>Riprendi</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => addTimeRestTimer(15)}
                    className="py-2.5 px-2 bg-zinc-800/90 hover:bg-zinc-700 active:scale-95 text-emerald-300 border border-emerald-500/30 rounded-2xl text-xs font-black flex items-center justify-center gap-1 transition-all"
                  >
                    <Plus className="w-3.5 h-3.5 text-emerald-400" />
                    <span>15s</span>
                  </button>
                </div>

                {/* Primary Return-to-Next-Round CTA */}
                <button
                  type="button"
                  onClick={handleSkipOrFinish}
                  className="w-full py-3.5 bg-emerald-500 hover:bg-emerald-400 active:scale-98 text-zinc-950 font-black text-xs uppercase tracking-wider rounded-2xl shadow-lg shadow-emerald-500/25 flex items-center justify-center gap-2 transition-all"
                >
                  <FastForward className="w-4 h-4 fill-current shrink-0" />
                  <span>
                    {restTimer.nextUp ? 'Vai al Giro Successivo' : 'Termina Riposo'}
                  </span>
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
};
