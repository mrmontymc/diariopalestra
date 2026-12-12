import React, { useState, useEffect, useRef } from 'react';
import { WorkoutProvider, useWorkout } from './context/WorkoutContext';
import { ThemeProvider } from './context/ThemeContext';
import { HeartRateProvider } from './context/HeartRateContext';
import { ToastProvider } from './context/ToastContext';
import { TabUiStateProvider } from './context/TabUiStateContext';
import { ActiveWorkoutView } from './components/ActiveWorkoutView';
import { ActiveCardioWorkoutView } from './components/ActiveCardioWorkoutView';
import { CardioSetupModal } from './components/CardioSetupModal';
import { RoutinesView } from './components/RoutinesView';
import { WeightTrackingView } from './components/WeightTrackingView';
import { WorkoutHistoryView } from './components/WorkoutHistoryView';
import { PdfGuideView } from './components/PdfGuideView';
import { RestTimerOverlay } from './components/RestTimerOverlay';
import { PWAInstallButton } from './components/PWAInstallButton';
import { NavySealWodsModal } from './components/NavySealWodsModal';
import { MetconCustomizerModal } from './components/MetconCustomizerModal';
import { ProgressionModal } from './components/ProgressionModal';
import { UserBiometricsModal } from './components/UserBiometricsModal';
import { SettingsModal } from './components/SettingsModal';
import { MetconResultLog, WorkoutRoutine } from './types/workout';
import { ALL_CROSSFIT_WODS } from './data/navySealWorkouts';
import { DEFAULT_WEEKLY_ROUTINES } from './data/defaultProgram';
import {
  getProgressionProgramById,
  getWeekPrescription,
  getDayPrescription,
  formatBlocksCompact,
  formatBlocksWithKg
} from './data/progressionPrograms';
import { classifyExerciseSemantics, resolveVariantForSemantics } from './utils/exerciseSemantics';
import {
  Dumbbell,
  Calendar,
  Trophy,
  History,
  FileText,
  Play,
  Heart,
  Activity,
  Shield,
  Coffee,
  TrendingUp,
  Target,
  StopCircle,
  RotateCcw,
  Plus,
  User,
  AlertTriangle,
  Settings,
  X
} from 'lucide-react';

type TabType = 'allenati' | 'schede' | 'pesi' | 'storico' | 'guida';

const WEEKDAY_MAP: Record<number, { key: WorkoutRoutine['dayKey']; label: string }> = {
  0: { key: 'dom', label: 'Domenica' },
  1: { key: 'lun', label: 'Lunedì' },
  2: { key: 'mar', label: 'Martedì' },
  3: { key: 'mer', label: 'Mercoledì' },
  4: { key: 'gio', label: 'Giovedì' },
  5: { key: 'ven', label: 'Venerdì' },
  6: { key: 'sab', label: 'Sabato' }
};

const MainNavigation: React.FC = () => {
  const {
    activeSession,
    startWorkout,
    startEmptyWorkout,
    startMetconWorkout,
    routines,
    variants,
    activeProgression,
    startProgressionSession,
    stopProgressionPlan,
    userProfile,
    storageWarning,
    dismissStorageWarning
  } = useWorkout();
  const [activeTab, setActiveTab] = useState<TabType>('allenati');
  const [showCardioSetupModal, setShowCardioSetupModal] = useState<boolean>(false);
  const [showNavySealModal, setShowNavySealModal] = useState<boolean>(false);
  const [customizingMetcon, setCustomizingMetcon] = useState<MetconResultLog | null>(null);
  const [progressionModalState, setProgressionModalState] = useState<{
    isOpen: boolean;
    mode: 'setup' | 'overview' | 'restart';
  }>({ isOpen: false, mode: 'setup' });
  const [confirmStopProgressionInline, setConfirmStopProgressionInline] = useState<boolean>(false);
  const [showBiometricsModal, setShowBiometricsModal] = useState<boolean>(false);
  const [showSettingsModal, setShowSettingsModal] = useState<boolean>(false);

  const scrollPositionsRef = useRef<Record<TabType, number>>({
    allenati: 0,
    schede: 0,
    pesi: 0,
    storico: 0,
    guida: 0
  });
  const prevTabRef = useRef<TabType>('allenati');

  const switchTab = (nextTab: TabType) => {
    if (nextTab === activeTab) {
      scrollPositionsRef.current[activeTab] = 0;
      const prefersReduced =
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      window.scrollTo?.({
        top: 0,
        behavior: (prefersReduced ? 'auto' : 'smooth') as ScrollBehavior
      });
      return;
    }

    scrollPositionsRef.current[activeTab] =
      typeof window !== 'undefined' ? window.scrollY || 0 : 0;
    setActiveTab(nextTab);
  };

  const openWorkoutTabAtTop = () => {
    scrollPositionsRef.current.allenati = 0;
    if (activeTab === 'allenati') {
      window.scrollTo?.({ top: 0, behavior: 'instant' as ScrollBehavior });
      return;
    }
    scrollPositionsRef.current[activeTab] =
      typeof window !== 'undefined' ? window.scrollY || 0 : 0;
    setActiveTab('allenati');
  };

  const handleStartSessionFromRoutines = () => {
    openWorkoutTabAtTop();
  };

  // Restore saved scroll position when switching tabs
  useEffect(() => {
    if (prevTabRef.current === activeTab) return;
    prevTabRef.current = activeTab;
    const savedY = scrollPositionsRef.current[activeTab] ?? 0;
    window.scrollTo?.({ top: savedY, behavior: 'instant' as ScrollBehavior });
  }, [activeTab]);

  // Hide global brand header while an active workout is on screen to avoid double sticky headers
  const isFullScreenWorkout = Boolean(activeSession) && activeTab === 'allenati';

  // All routines from "Schede" assigned to today's weekday (active workouts first, rest days after)
  const now = new Date();
  const todayInfo = WEEKDAY_MAP[now.getDay()] || WEEKDAY_MAP[1];
  const todayDateFormatted = now.toLocaleDateString('it-IT', {
    weekday: 'long',
    day: 'numeric',
    month: 'long'
  });

  const todayRoutines = routines
    .filter(r => r.dayKey === todayInfo.key)
    .sort((a, b) => Number(Boolean(a.isRestDay)) - Number(Boolean(b.isRestDay)));

  const buildRoutineSummary = (routine: WorkoutRoutine): string => {
    const parts: string[] = [];
    const ssCount = routine.superSets.length;
    const standaloneCount = routine.standaloneExercises?.length || 0;
    if (ssCount > 0) parts.push(`${ssCount} super serie`);
    if (standaloneCount > 0) {
      parts.push(standaloneCount === 1 ? '1 esercizio singolo' : `${standaloneCount} esercizi singoli`);
    }
    if (routine.metcon) parts.push('Metcon');
    if (routine.cardio) parts.push(`Cardio ${routine.cardio.durationMin}'`);
    return parts.join(' · ');
  };

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 flex flex-col font-sans selection:bg-emerald-500 selection:text-zinc-950 apple3d:selection:text-white">
      {/* Slim Brand Bar (hidden during active workout to maximize viewport focus) */}
      {!isFullScreenWorkout && (
        <header className="sticky top-0 z-20 bg-zinc-950/85 backdrop-blur-md border-b border-zinc-800/70 px-3.5 py-2">
          <div className="max-w-lg mx-auto flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-emerald-400 to-emerald-600 flex items-center justify-center text-zinc-950 shrink-0 apple3d:text-white">
                <Dumbbell className="w-4 h-4 stroke-[2.5]" />
              </div>
              <div className="min-w-0">
                <span className="font-bold text-sm tracking-tight text-white block leading-tight">
                  IronTrack
                </span>
                <p className="text-[10px] text-zinc-500 leading-none truncate hidden sm:block">
                  Workout & Progression Tracker
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <PWAInstallButton />

              {activeSession && activeTab !== 'allenati' && (
                <button
                  type="button"
                  onClick={() => switchTab('allenati')}
                  className="min-h-[44px] h-11 px-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-xs font-bold flex items-center gap-1.5 transition-colors shrink-0"
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-zinc-950 shrink-0" />
                  <span>Live</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setShowSettingsModal(true)}
                aria-label="Impostazioni"
                title="Impostazioni"
                className="min-w-[44px] min-h-[44px] w-11 h-11 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800/90 text-zinc-300 hover:text-white flex items-center justify-center transition-colors shrink-0"
              >
                <Settings className="w-4 h-4" />
              </button>
            </div>
          </div>
        </header>
      )}

      {/* Storage Error Banner (shown only on persistence errors like QuotaExceededError/SecurityError) */}
      {storageWarning && (
        <div
          role="alert"
          className="bg-amber-950/90 border-b border-amber-500/40 px-3.5 py-2 text-xs text-amber-200"
        >
          <div className="max-w-lg mx-auto flex items-center justify-between gap-2.5">
            <div className="flex items-start gap-2 min-w-0">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <span className="leading-snug">{storageWarning}</span>
            </div>
            <button
              type="button"
              onClick={dismissStorageWarning}
              className="min-w-[44px] min-h-[44px] w-11 h-11 -my-1 -mr-2 rounded-lg flex items-center justify-center text-amber-300/80 hover:text-white hover:bg-amber-900/60 shrink-0"
              aria-label="Chiudi avviso archiviazione"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Main View Area */}
      <main className="flex-1 max-w-lg w-full mx-auto">
        {activeTab === 'allenati' && (
          <div className="tab-enter">
            {activeSession ? (
            activeSession.routineId === 'cardio_standalone' ? (
              <ActiveCardioWorkoutView />
            ) : (
              <ActiveWorkoutView />
            )
          ) : (
            <div className="px-4 pt-4 pb-28 space-y-5">
              {/* Clean Day Header + Athlete Profile Trigger */}
              <div className="space-y-2.5">
                <div className="flex items-baseline justify-between gap-3">
                  <div className="min-w-0">
                    <h1 className="text-xl font-semibold tracking-tight text-white">
                      Allenati
                    </h1>
                    <p className="text-xs text-zinc-400 capitalize mt-0.5">
                      {todayDateFormatted}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => switchTab('schede')}
                    className="min-h-[44px] inline-flex items-center px-2 -mr-2 text-xs font-medium text-emerald-400 hover:text-emerald-300 transition-colors shrink-0"
                  >
                    Tutte le schede →
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setShowBiometricsModal(true)}
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-zinc-900/80 hover:bg-zinc-900 border border-zinc-800/90 flex items-center justify-between gap-2 text-xs transition-colors"
                >
                  <span className="flex items-center gap-2 text-zinc-300 min-w-0">
                    <User className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    <span className="truncate tabular-nums">
                      Profilo Kcal: <strong className="text-white">{userProfile.weightKg} kg</strong> · {userProfile.heightCm} cm · {userProfile.age} anni
                    </span>
                  </span>
                  <span className="text-[11px] font-semibold text-emerald-400 shrink-0">
                    Modifica
                  </span>
                </button>
              </div>

              {/* Section 0: Interactive Guided Progression (Start / Continue / Stop) */}
              <section className="space-y-2.5">
                <div className="flex items-baseline justify-between px-0.5">
                  <h2 className="text-xs font-semibold text-zinc-400">
                    Progressione Guidata
                  </h2>
                  {activeProgression && (
                    <span className="text-[11px] text-emerald-400 font-medium tabular-nums">
                      {activeProgression.status === 'completed'
                        ? 'Ciclo completato'
                        : `Sett. ${activeProgression.currentWeek}/${activeProgression.totalWeeks} · G${activeProgression.currentDayInWeek}`}
                    </span>
                  )}
                </div>

                {activeProgression ? (() => {
                  const prog = getProgressionProgramById(activeProgression.approachId);
                  const curWeek = getWeekPrescription(prog, activeProgression.currentWeek);
                  const curDay = getDayPrescription(curWeek, activeProgression.currentDayInWeek);
                  const totalSlots = activeProgression.totalWeeks * activeProgression.daysPerWeek;
                  const doneSlots = activeProgression.completedSessions.length;
                  const pct = Math.min(100, Math.round((doneSlots / Math.max(1, totalSlots)) * 100));

                  return (
                    <div className="bg-zinc-900 border border-emerald-500/35 rounded-2xl p-4 space-y-3 shadow-lg">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-9 h-9 rounded-xl bg-emerald-500/15 text-emerald-400 flex items-center justify-center shrink-0">
                            <TrendingUp className="w-4 h-4" />
                          </div>
                          <div className="min-w-0">
                            <h3 className="text-sm sm:text-base font-bold text-white truncate">
                              {activeProgression.approachName}
                            </h3>
                            <p className="text-[11px] text-zinc-400 truncate">
                              {curWeek.phase} · {curWeek.methodTag}
                            </p>
                          </div>
                        </div>

                        <span className="text-[11px] font-mono text-zinc-400 tabular-nums shrink-0">
                          {doneSlots}/{totalSlots}
                        </span>
                      </div>

                      {/* Slim Progress Bar */}
                      <div className="w-full h-1.5 bg-zinc-800 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-emerald-500 rounded-full transition-all duration-300"
                          style={{ width: `${pct}%` }}
                        />
                      </div>

                      {/* Next Session Prescription & Quantitative Targets */}
                      <div className="bg-zinc-950/75 border border-zinc-800/80 rounded-xl p-3 space-y-2">
                        <div className="flex items-baseline justify-between gap-2 text-[11px]">
                          <span className="text-zinc-400 font-medium">
                            Prossima: {curWeek.title} · {curDay.label}
                          </span>
                          <span className="font-mono text-emerald-400 tabular-nums shrink-0">
                            {formatBlocksCompact(curDay.blocks)}
                          </span>
                        </div>

                        <div className="divide-y divide-zinc-800/60">
                          {activeProgression.lifts.map(lift => {
                            const liftVar = resolveVariantForSemantics(lift.variantId, lift.variantName, variants);
                            const liftSem = classifyExerciseSemantics(liftVar);
                            const liftUnit = liftSem.displayExternalUnit;

                            return (
                              <div
                                key={lift.variantId}
                                className="py-1.5 first:pt-0 last:pb-0 flex items-baseline justify-between gap-2 text-xs"
                              >
                                <div className="min-w-0">
                                  <span className="font-medium text-zinc-200 truncate block">
                                    {lift.variantName}
                                  </span>
                                  {liftSem.isProgressionEligible ? (
                                    <span className="text-[10px] font-mono text-zinc-500 tabular-nums">
                                      {formatBlocksWithKg(
                                        curDay.blocks,
                                        lift,
                                        activeProgression.currentWeek,
                                        activeProgression.totalWeeks,
                                        liftUnit
                                      )}
                                    </span>
                                  ) : (
                                    <span className="text-[10px] text-amber-400/90 block">
                                      Non idoneo a % 1RM (piano legacy) · vedi Piano &amp; Obiettivi
                                    </span>
                                  )}
                                </div>
                                {liftSem.isProgressionEligible && (
                                  <span className="text-[11px] font-mono text-zinc-400 tabular-nums shrink-0">
                                    {lift.current1RM} →{' '}
                                    <strong className="text-emerald-400">
                                      {lift.target1RM} {liftUnit}
                                    </strong>
                                  </span>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>

                      {/* Last Session Interactive Coaching Note */}
                      {activeProgression.lastFeedback && (
                        <p
                          className={`text-[11px] leading-snug ${
                            activeProgression.lastFeedback.tone === 'caution'
                              ? 'text-amber-300'
                              : 'text-zinc-400'
                          }`}
                        >
                          {activeProgression.lastFeedback.message}
                        </p>
                      )}

                      {/* Primary Continue or Restart Action */}
                      {activeProgression.status === 'completed' ? (
                        <button
                          type="button"
                          onClick={() =>
                            setProgressionModalState({ isOpen: true, mode: 'restart' })
                          }
                          className="w-full py-3 bg-emerald-500 hover:bg-emerald-400 active:scale-[0.99] text-zinc-950 font-bold rounded-xl text-xs uppercase tracking-wider flex items-center justify-center gap-2 shadow-md shadow-emerald-500/15 transition-all"
                        >
                          <RotateCcw className="w-4 h-4 shrink-0" />
                          <span className="truncate">Nuovo Ciclo Progressione</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => startProgressionSession()}
                          className="w-full py-3 bg-emerald-500 hover:bg-emerald-400 active:scale-[0.99] text-zinc-950 font-bold rounded-xl text-xs uppercase tracking-wider flex items-center justify-center gap-2 shadow-md shadow-emerald-500/15 transition-all"
                        >
                          <Play className="w-4 h-4 fill-current shrink-0" />
                          <span className="truncate">
                            Avvia Seduta · Sett. {activeProgression.currentWeek} · G{activeProgression.currentDayInWeek}
                          </span>
                        </button>
                      )}

                      {/* Secondary Controls: Plan/Goals & Stop */}
                      {!confirmStopProgressionInline ? (
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              setProgressionModalState({ isOpen: true, mode: 'overview' })
                            }
                            className="py-2 rounded-xl bg-zinc-800/90 hover:bg-zinc-800 text-zinc-200 text-xs font-medium flex items-center justify-center gap-1.5 transition-colors"
                          >
                            <Target className="w-3.5 h-3.5 text-emerald-400" />
                            <span>Piano & Obiettivi</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmStopProgressionInline(true)}
                            className="py-2 rounded-xl bg-zinc-800/60 hover:bg-red-500/15 text-zinc-400 hover:text-red-400 text-xs font-medium flex items-center justify-center gap-1.5 transition-colors"
                          >
                            <StopCircle className="w-3.5 h-3.5" />
                            <span>Interrompi</span>
                          </button>
                        </div>
                      ) : (
                        <div className="p-2.5 rounded-xl bg-red-950/30 border border-red-500/35 flex items-center justify-between gap-2">
                          <span className="text-[11px] text-red-200">
                            Interrompere la progressione?
                          </span>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => setConfirmStopProgressionInline(false)}
                              className="px-2.5 py-1 rounded-lg bg-zinc-800 text-zinc-300 text-[11px] font-medium"
                            >
                              No
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                stopProgressionPlan();
                                setConfirmStopProgressionInline(false);
                              }}
                              className="px-2.5 py-1 rounded-lg bg-red-600 hover:bg-red-500 text-white text-[11px] font-semibold"
                            >
                              Interrompi
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })() : (
                  <div className="bg-zinc-900 border border-zinc-800/90 rounded-2xl p-4 space-y-3 shadow-lg">
                    <div className="flex items-center gap-2.5">
                      <div className="w-9 h-9 rounded-xl bg-emerald-500/15 text-emerald-400 flex items-center justify-center shrink-0">
                        <TrendingUp className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-sm sm:text-base font-bold text-white truncate">
                          Avvia una Progressione
                        </h3>
                        <p className="text-[11px] text-emerald-400/90 truncate">
                          Metodo Distribuito (Tidow) · Obiettivi di carico
                        </p>
                      </div>
                    </div>

                    <p className="text-xs text-zinc-400 leading-relaxed">
                      Imposta i massimali obiettivo sulle alzate di interesse e segui carichi e ripetizioni guidati seduta dopo seduta.
                    </p>

                    <button
                      type="button"
                      onClick={() =>
                        setProgressionModalState({ isOpen: true, mode: 'setup' })
                      }
                      className="w-full py-3 bg-zinc-800 hover:bg-zinc-700 border border-emerald-500/40 active:scale-[0.99] text-emerald-400 font-bold rounded-xl text-xs uppercase tracking-wider flex items-center justify-center gap-2 transition-all"
                    >
                      <Target className="w-4 h-4 shrink-0" />
                      <span>Configura Progressione</span>
                    </button>
                  </div>
                )}
              </section>

              {/* Section 1: All Routines Scheduled for Today */}
              <section className="space-y-2.5">
                <div className="flex items-baseline justify-between px-0.5">
                  <h2 className="text-xs font-semibold text-zinc-400">
                    Schede di {todayInfo.label}
                  </h2>
                  <span className="text-[11px] text-zinc-500 tabular-nums">
                    {todayRoutines.length === 1
                      ? '1 scheda'
                      : `${todayRoutines.length} schede`}
                  </span>
                </div>

                {todayRoutines.length === 0 ? (
                  <div className="bg-zinc-900/70 border border-zinc-800/80 rounded-2xl p-5 text-center space-y-2.5">
                    <p className="text-sm font-medium text-zinc-200">
                      Nessuna scheda abbinata a {todayInfo.label}
                    </p>
                    <p className="text-xs text-zinc-500">
                      Puoi creare una nuova scheda o assegnarne una esistente a {todayInfo.label} nella sezione Schede.
                    </p>
                    <button
                      type="button"
                      onClick={() => switchTab('schede')}
                      className="min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-xs font-semibold text-emerald-400 transition-colors"
                    >
                      Vai alle Schede
                    </button>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {todayRoutines.map(routine => {
                      const isCustom = !DEFAULT_WEEKLY_ROUTINES.some(d => d.id === routine.id);
                      const summaryText = buildRoutineSummary(routine);

                      if (routine.isRestDay) {
                        return (
                          <div
                            key={routine.id}
                            className="bg-zinc-900/60 border border-zinc-800/80 rounded-2xl p-4 flex items-start gap-3"
                          >
                            <div className="w-9 h-9 rounded-xl bg-zinc-800 text-zinc-400 flex items-center justify-center shrink-0 mt-0.5">
                              <Coffee className="w-4 h-4" />
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <h3 className="text-sm font-semibold text-zinc-200">
                                  {routine.title}
                                </h3>
                                <span className="text-[11px] text-zinc-500">
                                  · {routine.subtitle}
                                </span>
                              </div>
                              <p className="text-xs text-zinc-400 mt-1 leading-relaxed">
                                {routine.description}
                              </p>
                            </div>
                          </div>
                        );
                      }

                      return (
                        <div
                          key={routine.id}
                          className="bg-zinc-900 border border-zinc-800/90 rounded-2xl p-4 space-y-3 shadow-lg"
                        >
                          <div className="space-y-1">
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5 min-w-0 text-[11px] font-medium text-emerald-400">
                                <span>{routine.dayLabel}</span>
                                {isCustom && (
                                  <span className="text-cyan-400">· Personale</span>
                                )}
                              </div>
                              {routine.orderCode && (
                                <span className="text-[11px] text-zinc-500 font-medium truncate">
                                  {routine.orderCode}
                                </span>
                              )}
                            </div>

                            <h3 className="text-base font-bold text-white leading-snug">
                              {routine.title}
                            </h3>

                            {summaryText && (
                              <p className="text-xs text-zinc-400 tabular-nums">
                                {summaryText}
                              </p>
                            )}

                            {(routine.subtitle || routine.description) && (
                              <p className="text-xs text-zinc-500 line-clamp-2 pt-0.5 leading-relaxed">
                                {routine.description || routine.subtitle}
                              </p>
                            )}
                          </div>

                          <button
                            type="button"
                            onClick={() => startWorkout(routine.id)}
                            className="w-full py-3 bg-emerald-500 hover:bg-emerald-400 active:scale-[0.99] text-zinc-950 font-bold rounded-xl text-xs uppercase tracking-wider flex items-center justify-center gap-2 shadow-md shadow-emerald-500/15 transition-all"
                          >
                            <Play className="w-4 h-4 fill-current" />
                            <span className="truncate">Avvia {routine.title}</span>
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Quick-Start Empty Customizable Routine Card */}
                <div className="bg-zinc-900/90 border border-dashed border-zinc-700/90 hover:border-emerald-500/45 rounded-2xl p-4 space-y-3 shadow-lg transition-colors">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 flex items-center justify-center shrink-0">
                      <Plus className="w-4 h-4 stroke-[2.5]" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-sm sm:text-base font-bold text-white truncate">
                        Nuova Scheda Vuota
                      </h3>
                      <p className="text-[11px] text-emerald-400/90 truncate">
                        Seduta libera · Personalizza al momento
                      </p>
                    </div>
                  </div>

                  <p className="text-xs text-zinc-400 leading-relaxed">
                    Inizia da zero e aggiungi dal vivo esercizi singoli, super serie, Metcon o cardio, salvandola se vuoi nelle Schede.
                  </p>

                  <button
                    type="button"
                    onClick={() => startEmptyWorkout()}
                    className="w-full py-3 bg-zinc-800 hover:bg-zinc-700 border border-emerald-500/40 active:scale-[0.99] text-emerald-400 font-bold rounded-xl text-xs uppercase tracking-wider flex items-center justify-center gap-2 transition-all"
                  >
                    <Plus className="w-4 h-4 stroke-[2.5] shrink-0" />
                    <span>Inizia Scheda Vuota</span>
                  </button>
                </div>
              </section>

              {/* Section 2: Cardio & CrossFit WODs */}
              <section className="space-y-3">
                <h2 className="text-xs font-semibold text-zinc-400 px-0.5">
                  Cardio & WOD
                </h2>

                {/* Direct Cardio Session */}
                <div className="bg-gradient-to-br from-zinc-900 via-zinc-900 to-rose-950/30 border border-rose-500/30 rounded-2xl p-4 text-left shadow-lg space-y-3 relative overflow-hidden">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-rose-500 to-orange-500 flex items-center justify-center text-white shrink-0">
                        <Heart className="w-4 h-4 fill-current" />
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-sm sm:text-base font-bold text-white truncate">
                          Seduta Cardio Live
                        </h3>
                        <p className="text-[11px] text-rose-300/90 truncate">
                          Tempo o intervalli · Zone FC Z1-Z5
                        </p>
                      </div>
                    </div>
                  </div>

                  <p className="text-xs text-zinc-400 leading-relaxed">
                    Vogatore, Air Bike, Corsa o Corda con fascia cardio BLE e zone FC in tempo reale.
                  </p>

                  <button
                    type="button"
                    onClick={() => setShowCardioSetupModal(true)}
                    className="w-full py-3 bg-gradient-to-r from-rose-500 to-orange-500 hover:from-rose-400 hover:to-orange-400 active:scale-[0.99] text-white font-bold rounded-xl text-xs uppercase tracking-wider flex items-center justify-center gap-2 shadow-md shadow-rose-500/20 transition-all"
                  >
                    <Activity className="w-4 h-4 shrink-0" />
                    <span>Avvia Seduta Cardio</span>
                  </button>
                </div>

                {/* CrossFit & Navy SEAL Hero WODs */}
                <div className="bg-gradient-to-br from-zinc-900 via-zinc-900 to-amber-950/30 border border-amber-500/35 rounded-2xl p-4 text-left shadow-lg space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-9 h-9 rounded-xl bg-amber-500/20 border border-amber-500/35 flex items-center justify-center text-amber-400 shrink-0">
                        <Shield className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-sm sm:text-base font-bold text-white truncate">
                          WOD CrossFit & Navy SEAL ({ALL_CROSSFIT_WODS.length})
                        </h3>
                        <p className="text-[11px] text-amber-300/90 truncate">
                          The Girls · Hero WOD · RX & Scaled
                        </p>
                      </div>
                    </div>
                  </div>

                  <p className="text-xs text-zinc-400 leading-relaxed">
                    Fran, Cindy, Helen, Grace, Murph, DT, Kalsu, Filthy Fifty e Test BUD/S.
                  </p>

                  <button
                    type="button"
                    onClick={() => setShowNavySealModal(true)}
                    className="w-full py-3 bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 active:scale-[0.99] text-zinc-950 font-black rounded-xl text-xs uppercase tracking-wider flex items-center justify-center gap-2 shadow-md shadow-amber-500/20 transition-all"
                  >
                    <Shield className="w-4 h-4 shrink-0" />
                    <span>Sfoglia Catalogo WOD</span>
                  </button>
                </div>
              </section>
            </div>
          )}
          </div>
        )}

        {activeTab === 'schede' && (
          <div className="tab-enter">
            <RoutinesView onStartSession={handleStartSessionFromRoutines} />
          </div>
        )}

        {activeTab === 'pesi' && (
          <div className="tab-enter">
            <WeightTrackingView />
          </div>
        )}

        {activeTab === 'storico' && (
          <div className="tab-enter">
            <WorkoutHistoryView />
          </div>
        )}

        {activeTab === 'guida' && (
          <div className="tab-enter">
            <PdfGuideView />
          </div>
        )}
      </main>

      {/* Floating Rest Timer Component */}
      <RestTimerOverlay />

      {/* Cardio Setup Modal */}
      <CardioSetupModal
        isOpen={showCardioSetupModal}
        onClose={() => setShowCardioSetupModal(false)}
      />

      {/* Navy SEAL Hero WODs Modal */}
      <NavySealWodsModal
        isOpen={showNavySealModal}
        onClose={() => setShowNavySealModal(false)}
        onStartSession={openWorkoutTabAtTop}
        onCustomize={metconLog => setCustomizingMetcon(metconLog)}
      />

      {/* Progression Setup / Roadmap Modal */}
      <ProgressionModal
        isOpen={progressionModalState.isOpen}
        mode={progressionModalState.mode}
        onClose={() => setProgressionModalState(prev => ({ ...prev, isOpen: false }))}
        onStartSession={openWorkoutTabAtTop}
      />

      {/* Global Settings Modal */}
      <SettingsModal
        isOpen={showSettingsModal}
        onClose={() => setShowSettingsModal(false)}
        onOpenBiometrics={() => setShowBiometricsModal(true)}
        onNavigateToHistory={() => switchTab('storico')}
        onNavigateToRoutines={() => switchTab('schede')}
      />

      {/* User Biometrics Modal */}
      <UserBiometricsModal
        isOpen={showBiometricsModal}
        onClose={() => setShowBiometricsModal(false)}
      />

      {/* Metcon Customizer Modal */}
      {customizingMetcon && (
        <MetconCustomizerModal
          isOpen={true}
          currentMetcon={customizingMetcon}
          onClose={() => setCustomizingMetcon(null)}
          onApply={finalMetcon => {
            startMetconWorkout(finalMetcon);
            setCustomizingMetcon(null);
            openWorkoutTabAtTop();
          }}
        />
      )}

      {/* Mobile-First Bottom Navigation Bar */}
      <nav
        aria-label="Navigazione principale"
        className="fixed bottom-0 left-0 right-0 z-30 bg-zinc-950/95 backdrop-blur-xl border-t border-zinc-800/80 pb-safe"
      >
        <div className="max-w-lg mx-auto grid grid-cols-5 px-1.5 py-1 gap-1">
          {[
            { id: 'allenati' as TabType, label: 'Allenati', icon: Dumbbell },
            { id: 'schede' as TabType, label: 'Schede', icon: Calendar },
            { id: 'pesi' as TabType, label: 'Pesi & PR', icon: Trophy },
            { id: 'storico' as TabType, label: 'Storico', icon: History },
            { id: 'guida' as TabType, label: 'Guida', icon: FileText }
          ].map(item => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={isActive ? 'page' : undefined}
                onClick={() => switchTab(item.id)}
                className={`min-h-[48px] flex flex-col items-center justify-center py-1.5 rounded-xl transition-all relative ${
                  isActive
                    ? 'text-emerald-400 font-semibold apple3d:bg-white apple3d:text-emerald-700 apple3d:shadow-[0_4px_12px_-3px_rgba(15,23,42,0.12),0_1px_0_rgba(148,163,184,0.28),inset_0_1px_0_#ffffff]'
                    : 'text-zinc-500 hover:text-zinc-200 apple3d:hover:bg-white/50'
                }`}
              >
                {isActive && (
                  <span className="w-5 h-0.5 rounded-full bg-emerald-400 absolute top-0 apple3d:hidden" />
                )}
                <div className="relative">
                  <Icon className={`w-5 h-5 mb-0.5 ${isActive ? 'stroke-[2.25]' : ''}`} />
                  {item.id === 'allenati' && activeSession && (
                    <span className="w-2 h-2 rounded-full bg-emerald-400 ring-2 ring-zinc-950 absolute -top-0.5 -right-1 apple3d:bg-emerald-500" />
                  )}
                </div>
                <span className="text-[10px] tracking-tight leading-none">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
};

export default function App() {
  return (
    <ThemeProvider>
      <ToastProvider>
        <TabUiStateProvider>
          <WorkoutProvider>
            <HeartRateProvider>
              <MainNavigation />
            </HeartRateProvider>
          </WorkoutProvider>
        </TabUiStateProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}
