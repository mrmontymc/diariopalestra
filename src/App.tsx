import React, { useState } from 'react';
import { WorkoutProvider, useWorkout } from './context/WorkoutContext';
import { HeartRateProvider } from './context/HeartRateContext';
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
import { MetconResultLog, WorkoutRoutine } from './types/workout';
import { ALL_CROSSFIT_WODS } from './data/navySealWorkouts';
import { DEFAULT_WEEKLY_ROUTINES } from './data/defaultProgram';
import {
  Dumbbell,
  Calendar,
  Trophy,
  History,
  FileText,
  Flame,
  Play,
  Heart,
  Activity,
  Shield,
  Coffee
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
  const { activeSession, startWorkout, startMetconWorkout, routines } = useWorkout();
  const [activeTab, setActiveTab] = useState<TabType>('allenati');
  const [showCardioSetupModal, setShowCardioSetupModal] = useState<boolean>(false);
  const [showNavySealModal, setShowNavySealModal] = useState<boolean>(false);
  const [customizingMetcon, setCustomizingMetcon] = useState<MetconResultLog | null>(null);

  const handleStartSessionFromRoutines = () => {
    setActiveTab('allenati');
  };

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
    <div className="min-h-screen bg-zinc-950 text-zinc-100 flex flex-col font-sans selection:bg-emerald-500 selection:text-zinc-950">
      {/* Top Brand Bar */}
      <header className="sticky top-0 z-20 bg-zinc-950/80 backdrop-blur-md border-b border-zinc-800/80 px-4 py-2.5">
        <div className="max-w-lg mx-auto flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-emerald-400 to-emerald-600 flex items-center justify-center shadow-lg shadow-emerald-500/20 text-zinc-950 font-black">
              <Dumbbell className="w-4 h-4 stroke-[2.5]" />
            </div>
            <div>
              <div className="flex items-center gap-1.5">
                <span className="font-extrabold text-sm tracking-tight text-white">
                  IronTrack
                </span>
                <span className="px-1.5 py-0.2 text-[9px] font-black uppercase tracking-wider rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                  Super Serie 4×5
                </span>
              </div>
              <p className="text-[10px] text-zinc-400 leading-none">
                Gym Workout & Progression Tracker
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <PWAInstallButton />

            {/* Quick Active Workout Pill in header if running */}
            {activeSession && activeTab !== 'allenati' && (
              <button
                type="button"
                onClick={() => setActiveTab('allenati')}
                className="px-2.5 py-1 rounded-xl bg-emerald-500 text-zinc-950 text-xs font-bold flex items-center gap-1.5 animate-pulse shadow-md shadow-emerald-500/30"
              >
                <Flame className="w-3.5 h-3.5 fill-current" />
                In Corso
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main View Area */}
      <main className="flex-1 max-w-lg w-full mx-auto">
        {activeTab === 'allenati' && (
          activeSession ? (
            activeSession.routineId === 'cardio_standalone' ? (
              <ActiveCardioWorkoutView />
            ) : (
              <ActiveWorkoutView />
            )
          ) : (
            <div className="px-4 pt-4 pb-28 space-y-5">
              {/* Clean Day Header */}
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
                  onClick={() => setActiveTab('schede')}
                  className="text-xs font-medium text-emerald-400 hover:text-emerald-300 transition-colors shrink-0"
                >
                  Tutte le schede →
                </button>
              </div>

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
                      onClick={() => setActiveTab('schede')}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-xs font-semibold text-emerald-400 transition-colors"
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
                    Vogatore, Air Bike, Corsa, SkiErg o Corda con fascia cardio Bluetooth e zone di allenamento colorate in tempo reale.
                  </p>

                  <button
                    type="button"
                    onClick={() => setShowCardioSetupModal(true)}
                    className="w-full py-3 bg-gradient-to-r from-rose-500 to-orange-500 hover:from-rose-400 hover:to-orange-400 active:scale-[0.99] text-white font-bold rounded-xl text-xs uppercase tracking-wider flex items-center justify-center gap-2 shadow-md shadow-rose-500/20 transition-all"
                  >
                    <Activity className="w-4 h-4" />
                    Configura & Avvia Cardio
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
                    Fran, Cindy, Helen, Grace, Murph, DT, Kalsu, Filthy Fifty, Fight Gone Bad e Test BUD/S.
                  </p>

                  <button
                    type="button"
                    onClick={() => setShowNavySealModal(true)}
                    className="w-full py-3 bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 active:scale-[0.99] text-zinc-950 font-black rounded-xl text-xs uppercase tracking-wider flex items-center justify-center gap-2 shadow-md shadow-amber-500/20 transition-all"
                  >
                    <Shield className="w-4 h-4" />
                    Scegli & Avvia WOD CrossFit
                  </button>
                </div>
              </section>
            </div>
          )
        )}

        {activeTab === 'schede' && (
          <RoutinesView onStartSession={handleStartSessionFromRoutines} />
        )}

        {activeTab === 'pesi' && (
          <WeightTrackingView />
        )}

        {activeTab === 'storico' && (
          <WorkoutHistoryView />
        )}

        {activeTab === 'guida' && (
          <PdfGuideView />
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
        onStartSession={() => setActiveTab('allenati')}
        onCustomize={metconLog => setCustomizingMetcon(metconLog)}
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
            setActiveTab('allenati');
          }}
        />
      )}

      {/* Mobile-First Bottom Navigation Bar */}
      <nav className="fixed bottom-0 left-0 right-0 z-30 bg-zinc-950/95 backdrop-blur-xl border-t border-zinc-800/80 pb-safe">
        <div className="max-w-lg mx-auto flex items-center justify-around px-2 py-1.5">
          <button
            type="button"
            onClick={() => setActiveTab('allenati')}
            className={`flex flex-col items-center py-1 px-3 rounded-2xl transition-all relative ${
              activeTab === 'allenati'
                ? 'text-emerald-400 font-bold'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            {activeSession && (
              <span className="w-2 h-2 rounded-full bg-emerald-400 absolute top-1 right-3 animate-ping" />
            )}
            <Dumbbell className="w-5 h-5 mb-0.5" />
            <span className="text-[10px] tracking-tight">Allenati</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('schede')}
            className={`flex flex-col items-center py-1 px-3 rounded-2xl transition-all ${
              activeTab === 'schede'
                ? 'text-emerald-400 font-bold'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Calendar className="w-5 h-5 mb-0.5" />
            <span className="text-[10px] tracking-tight">Schede</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('pesi')}
            className={`flex flex-col items-center py-1 px-3 rounded-2xl transition-all ${
              activeTab === 'pesi'
                ? 'text-emerald-400 font-bold'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Trophy className="w-5 h-5 mb-0.5" />
            <span className="text-[10px] tracking-tight">Pesi & PR</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('storico')}
            className={`flex flex-col items-center py-1 px-3 rounded-2xl transition-all ${
              activeTab === 'storico'
                ? 'text-emerald-400 font-bold'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <History className="w-5 h-5 mb-0.5" />
            <span className="text-[10px] tracking-tight">Storico</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('guida')}
            className={`flex flex-col items-center py-1 px-3 rounded-2xl transition-all ${
              activeTab === 'guida'
                ? 'text-emerald-400 font-bold'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <FileText className="w-5 h-5 mb-0.5" />
            <span className="text-[10px] tracking-tight">Guida PDF</span>
          </button>
        </div>
      </nav>
    </div>
  );
};

export default function App() {
  return (
    <WorkoutProvider>
      <HeartRateProvider>
        <MainNavigation />
      </HeartRateProvider>
    </WorkoutProvider>
  );
}
