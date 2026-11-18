import React, { useState } from 'react';
import { useWorkout } from '../context/WorkoutContext';
import { WorkoutRoutine, MetconResultLog } from '../types/workout';
import { RoutineEditorModal } from './RoutineEditorModal';
import { RoutineCreatorModal } from './RoutineCreatorModal';
import { WarmupModal } from './WarmupModal';
import { MetconGeneratorModal } from './MetconGeneratorModal';
import { MetconCustomizerModal } from './MetconCustomizerModal';
import { NavySealWodsModal } from './NavySealWodsModal';
import { NAVY_SEAL_WORKOUTS, ALL_CROSSFIT_WODS } from '../data/navySealWorkouts';
import { DEFAULT_WEEKLY_ROUTINES } from '../data/defaultProgram';
import {
  Play,
  Edit3,
  RotateCcw,
  Calendar,
  Sparkles,
  Flame,
  Coffee,
  Dices,
  Plus,
  Shield,
  Copy,
  Dumbbell,
  Trash2,
  AlertTriangle
} from 'lucide-react';

interface RoutinesViewProps {
  onStartSession: () => void;
}

export const RoutinesView: React.FC<RoutinesViewProps> = ({ onStartSession }) => {
  const {
    routines,
    startWorkout,
    duplicateRoutine,
    deleteRoutine,
    resetRoutinesToDefault,
    playedVolleyballFriday,
    setPlayedVolleyballFriday,
    startMetconWorkout
  } = useWorkout();

  const [editingRoutine, setEditingRoutine] = useState<WorkoutRoutine | null>(null);
  const [confirmDeleteRoutineId, setConfirmDeleteRoutineId] = useState<string | null>(null);
  const [showRoutineCreator, setShowRoutineCreator] = useState(false);
  const [selectedWarmupDayKey, setSelectedWarmupDayKey] = useState<string | null>(null);
  const [showResetRoutinesConfirm, setShowResetRoutinesConfirm] = useState(false);
  const [showMetconGenerator, setShowMetconGenerator] = useState(false);
  const [showNavySealModal, setShowNavySealModal] = useState(false);
  const [customizingMetcon, setCustomizingMetcon] = useState<MetconResultLog | null>(null);

  const handleStartWorkout = (routineId: string) => {
    startWorkout(routineId);
    onStartSession();
  };

  return (
    <div className="space-y-4 pb-28 pt-3 px-3 sm:px-4 max-w-lg mx-auto">
      {/* Title & Weekly Overview Header */}
      <div className="bg-zinc-900 border border-zinc-800 rounded-3xl p-4 shadow-xl space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0">
              <Calendar className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h1 className="text-base font-bold text-white truncate">
                Schede di Allenamento ({routines.length})
              </h1>
              <p className="text-[11px] text-zinc-400 truncate">
                Personalizza ogni blocco o crea da zero / format standard
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowResetRoutinesConfirm(true)}
            className="p-2 text-zinc-500 hover:text-emerald-400 rounded-xl hover:bg-zinc-800 transition-colors shrink-0"
            title="Ripristina schede originali PDF"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
        </div>

        {/* Create New Routine CTA */}
        <button
          type="button"
          onClick={() => setShowRoutineCreator(true)}
          className="w-full py-3 px-4 bg-emerald-500 hover:bg-emerald-400 active:scale-98 text-zinc-950 font-black text-xs uppercase tracking-wider rounded-2xl shadow-lg shadow-emerald-500/20 flex items-center justify-center gap-2 transition-all"
        >
          <Plus className="w-4 h-4 stroke-[3]" />
          <span>Crea Nuova Scheda (Da Zero o Format Standard)</span>
        </button>

        {/* Dynamic Volleyball Toggle Rule (from PDF Page 1) */}
        <div className="p-3 bg-zinc-800/80 border border-zinc-700/70 rounded-2xl">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-1.5 text-xs font-bold text-amber-300 mb-0.5">
                <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                Regola Pallavolo (Venerdì/Sabato)
              </div>
              <p className="text-[11px] text-zinc-400 leading-snug">
                Se hai giocato venerdì, al sabato alleggerisce hip thrust e goblet squat (-20-25%).
              </p>
            </div>
            <label className="relative inline-flex items-center cursor-pointer shrink-0 mt-1">
              <input
                type="checkbox"
                checked={playedVolleyballFriday}
                onChange={e => setPlayedVolleyballFriday(e.target.checked)}
                className="sr-only peer"
              />
              <div className="w-11 h-6 bg-zinc-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-amber-500"></div>
            </label>
          </div>
        </div>
      </div>

      {/* CROSSFIT NAVY SEAL HERO WODS & RANDOM METCON TOOLS */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {/* Navy SEAL WODs Card */}
        <div className="bg-gradient-to-br from-amber-950/35 via-zinc-900 to-zinc-900 border border-amber-500/40 rounded-3xl p-4 shadow-xl flex flex-col justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <div className="w-9 h-9 rounded-2xl bg-amber-500/20 text-amber-400 flex items-center justify-center border border-amber-500/35 shrink-0">
              <Shield className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <span className="text-[10px] font-black uppercase tracking-wider text-amber-400 block">
                CrossFit & Navy SEAL
              </span>
              <h2 className="text-sm font-black text-white leading-tight">
                Catalogo WOD ({ALL_CROSSFIT_WODS.length})
              </h2>
              <p className="text-[11px] text-zinc-400 mt-0.5 leading-snug">
                The Girls, Murph, DT, Filthy Fifty, {NAVY_SEAL_WORKOUTS.length} SEAL & Hero WOD.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowNavySealModal(true)}
            className="w-full py-2.5 px-3 bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 active:scale-98 text-zinc-950 font-black text-xs uppercase tracking-wider rounded-xl shadow-md shadow-amber-500/20 flex items-center justify-center gap-1.5 transition-all"
          >
            <Shield className="w-3.5 h-3.5" />
            <span>Apri Catalogo WOD</span>
          </button>
        </div>

        {/* Random Metcon Generator Card */}
        <div className="bg-gradient-to-br from-orange-950/35 via-zinc-900 to-zinc-900 border border-orange-500/40 rounded-3xl p-4 shadow-xl flex flex-col justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <div className="w-9 h-9 rounded-2xl bg-orange-500/20 text-orange-400 flex items-center justify-center border border-orange-500/35 shrink-0">
              <Flame className="w-5 h-5 fill-current" />
            </div>
            <div className="min-w-0">
              <span className="text-[10px] font-black uppercase tracking-wider text-orange-400 block">
                9 - 15 Minuti
              </span>
              <h2 className="text-sm font-black text-white leading-tight">
                Generatore Metcon
              </h2>
              <p className="text-[11px] text-zinc-400 mt-0.5 leading-snug">
                1 Cardio calorie + 2/3 Funzionali casuali (AMRAP/EMOM).
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowMetconGenerator(true)}
            className="w-full py-2.5 px-3 bg-zinc-800 hover:bg-zinc-700 border border-orange-500/40 active:scale-98 text-orange-300 font-black text-xs uppercase tracking-wider rounded-xl flex items-center justify-center gap-1.5 transition-all"
          >
            <Dices className="w-4 h-4" />
            <span>Genera Metcon</span>
          </button>
        </div>
      </div>

      {/* Routine Cards List */}
      <div className="space-y-3">
        {routines.map(routine => {
          const isRest = routine.isRestDay;
          const standaloneBlocks = routine.standaloneExercises || [];
          const isCustomAdded = !DEFAULT_WEEKLY_ROUTINES.some(d => d.id === routine.id);
          const isConfirmingDelete = confirmDeleteRoutineId === routine.id;

          return (
            <div
              key={routine.id}
              className={`border rounded-3xl p-4 transition-all shadow-lg ${
                isRest
                  ? 'bg-zinc-900/50 border-zinc-800/70'
                  : isCustomAdded
                  ? 'bg-zinc-900 border-emerald-500/30 hover:border-emerald-500/50'
                  : 'bg-zinc-900 border-zinc-800 hover:border-zinc-700'
              }`}
            >
              {/* Day badge & title */}
              <div className="flex items-start justify-between gap-2 mb-2">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-1 flex-wrap">
                    <span
                      className={`px-2.5 py-0.5 rounded-lg text-xs font-black uppercase tracking-wider ${
                        isRest
                          ? 'bg-zinc-800 text-zinc-400'
                          : 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
                      }`}
                    >
                      {routine.dayLabel}
                    </span>
                    <span className="text-xs font-semibold text-zinc-400">
                      {routine.orderCode}
                    </span>
                    {isCustomAdded && (
                      <span className="text-[11px] font-bold text-cyan-400">
                        · Personale
                      </span>
                    )}
                  </div>

                  <h2 className="text-base font-bold text-white truncate">
                    {routine.title}
                  </h2>
                  <p className="text-xs text-zinc-400 mt-0.5 truncate">
                    {routine.subtitle}
                  </p>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => duplicateRoutine(routine.id)}
                    className="min-w-[40px] min-h-[40px] p-2 text-zinc-400 hover:text-emerald-400 rounded-xl hover:bg-zinc-800 flex items-center justify-center transition-colors"
                    title="Duplica scheda"
                    aria-label={`Duplica ${routine.title}`}
                  >
                    <Copy className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingRoutine(routine)}
                    className="min-w-[40px] min-h-[40px] p-2 text-zinc-400 hover:text-white rounded-xl hover:bg-zinc-800 flex items-center justify-center transition-colors"
                    title="Modifica struttura scheda"
                    aria-label={`Modifica ${routine.title}`}
                  >
                    <Edit3 className="w-4 h-4" />
                  </button>
                  {routines.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        setConfirmDeleteRoutineId(isConfirmingDelete ? null : routine.id)
                      }
                      className={`min-w-[40px] min-h-[40px] p-2 rounded-xl flex items-center justify-center transition-colors ${
                        isConfirmingDelete
                          ? 'bg-red-500/20 text-red-400'
                          : isCustomAdded
                          ? 'text-red-400/80 hover:text-red-400 hover:bg-red-500/15'
                          : 'text-zinc-500 hover:text-red-400 hover:bg-red-500/10'
                      }`}
                      title="Elimina scheda"
                      aria-label={`Elimina ${routine.title}`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>

              {/* Inline Delete Confirmation Banner */}
              {isConfirmingDelete && (
                <div className="mb-3 p-3 bg-red-950/35 border border-red-500/40 rounded-2xl space-y-2 animate-in fade-in duration-150">
                  <div className="flex items-center gap-2 text-xs font-bold text-red-200">
                    <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
                    <span>Eliminare definitivamente la scheda "{routine.title}"?</span>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteRoutineId(null)}
                      className="flex-1 py-2 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 rounded-xl text-xs font-bold"
                    >
                      Annulla
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        deleteRoutine(routine.id);
                        setConfirmDeleteRoutineId(null);
                      }}
                      className="flex-1 py-2 bg-red-500 hover:bg-red-400 text-white rounded-xl text-xs font-black"
                    >
                      Elimina Scheda
                    </button>
                  </div>
                </div>
              )}

              {/* Routine exercises preview */}
              {!isRest ? (
                <>
                  <div className="space-y-1.5 my-3 bg-zinc-950/60 p-3 rounded-2xl border border-zinc-800/80">
                    {/* Standalone Blocks Preview */}
                    {standaloneBlocks.map((block, bIdx) => (
                      <div key={block.id} className="text-xs flex items-center justify-between">
                        <div className="flex items-center gap-1.5 truncate">
                          <span className="w-4 h-4 rounded text-[10px] font-bold bg-violet-500/20 text-violet-300 border border-violet-500/30 flex items-center justify-center shrink-0">
                            {bIdx + 1}
                          </span>
                          <span className="text-zinc-200 font-medium truncate">
                            {block.label}
                          </span>
                        </div>
                        <span className="text-[11px] font-mono text-violet-300 shrink-0 ml-2">
                          {block.targetSets}×{block.targetReps}
                        </span>
                      </div>
                    ))}

                    {/* Super Sets Preview */}
                    {routine.superSets.map(pair => (
                      <div key={pair.id} className="text-xs flex items-center justify-between">
                        <div className="flex items-center gap-1.5 truncate">
                          <span className="w-4 h-4 rounded text-[10px] font-bold bg-zinc-800 text-zinc-300 flex items-center justify-center shrink-0">
                            {pair.code}
                          </span>
                          <span className="text-zinc-200 font-medium truncate">
                            {pair.primary.label.split('(')[0]} + {pair.secondary.label.split('(')[0]}
                          </span>
                        </div>
                        <span className="text-[11px] font-mono text-zinc-400 shrink-0 ml-2">
                          {pair.targetRounds}×{pair.primary.targetReps.replace('4×', '').replace('3×', '')}
                        </span>
                      </div>
                    ))}

                    {/* Metcon preview */}
                    {routine.metcon && (
                      <div className="pt-1.5 mt-1.5 border-t border-zinc-800 flex items-center justify-between text-xs text-orange-400 font-medium">
                        <span className="flex items-center gap-1 truncate">
                          <Flame className="w-3.5 h-3.5 shrink-0" />
                          {routine.metcon.title}
                        </span>
                        <span className="text-[10px] text-zinc-400 shrink-0 ml-2">
                          {Math.round((routine.metcon.timeCapSec || routine.metcon.durationSec || 600) / 60)}'
                        </span>
                      </div>
                    )}

                    {/* Cardio preview */}
                    {routine.cardio && (
                      <div className="pt-1.5 mt-1.5 border-t border-zinc-800 flex items-center justify-between text-xs text-cyan-400 font-medium">
                        <span className="truncate">🚣 {routine.cardio.title}</span>
                        <span className="text-[10px] text-zinc-400 shrink-0 ml-2">{routine.cardio.durationMin}'</span>
                      </div>
                    )}

                    {standaloneBlocks.length === 0 &&
                      routine.superSets.length === 0 &&
                      !routine.metcon &&
                      !routine.cardio && (
                        <div className="text-[11px] text-zinc-500 text-center py-1 flex items-center justify-center gap-1">
                          <Dumbbell className="w-3.5 h-3.5" />
                          <span>Scheda vuota — tocca l'icona modifica per aggiungere blocchi</span>
                        </div>
                      )}
                  </div>

                  {/* Riscaldamento Specifico Button */}
                  <button
                    type="button"
                    onClick={() => setSelectedWarmupDayKey(routine.dayKey)}
                    className="w-full mb-2 py-2 px-3 bg-orange-500/10 hover:bg-orange-500/20 active:scale-98 border border-orange-500/25 rounded-2xl flex items-center justify-between text-xs font-semibold text-orange-300 transition-all"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="w-5 h-5 rounded-lg bg-orange-500/20 text-orange-400 flex items-center justify-center shrink-0">
                        <Flame className="w-3.5 h-3.5 fill-current" />
                      </div>
                      <span className="font-bold text-white truncate">
                        Vedi Riscaldamento Specifico (5' + 6-8')
                      </span>
                    </div>
                    <span className="text-[10px] text-orange-400 bg-orange-500/15 px-2 py-0.5 rounded-lg shrink-0">
                      Guida PDF
                    </span>
                  </button>

                  {/* Start Workout Button */}
                  <button
                    type="button"
                    onClick={() => handleStartWorkout(routine.id)}
                    className="w-full py-3 bg-emerald-500 hover:bg-emerald-400 active:scale-98 text-zinc-950 font-bold rounded-2xl text-xs uppercase tracking-wider flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/10 transition-all"
                  >
                    <Play className="w-4 h-4 fill-current" />
                    Inizia Questa Seduta
                  </button>
                </>
              ) : (
                <div className="py-3 px-3 bg-zinc-950/40 rounded-2xl border border-zinc-800/60 flex items-center gap-3">
                  <div className="p-2 rounded-xl bg-zinc-800 text-zinc-400 shrink-0">
                    <Coffee className="w-5 h-5" />
                  </div>
                  <div className="text-xs text-zinc-400">
                    {routine.description}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Routine Creator Modal (Templates + From Scratch) */}
      <RoutineCreatorModal
        isOpen={showRoutineCreator}
        onClose={() => setShowRoutineCreator(false)}
        onCreated={(newRoutine, openEditor) => {
          setShowRoutineCreator(false);
          if (openEditor) {
            setEditingRoutine(newRoutine);
          }
        }}
      />

      {/* Routine Editor Modal */}
      {editingRoutine && (
        <RoutineEditorModal
          routine={editingRoutine}
          isOpen={true}
          onClose={() => setEditingRoutine(null)}
        />
      )}

      {/* Warmup Modal */}
      {selectedWarmupDayKey && (
        <WarmupModal
          isOpen={true}
          onClose={() => setSelectedWarmupDayKey(null)}
          dayKey={selectedWarmupDayKey as any}
        />
      )}

      {/* Navy SEAL Hero WODs Modal */}
      <NavySealWodsModal
        isOpen={showNavySealModal}
        onClose={() => setShowNavySealModal(false)}
        onStartSession={() => onStartSession()}
        onCustomize={metconLog => setCustomizingMetcon(metconLog)}
      />

      {/* Metcon Generator Modal */}
      {showMetconGenerator && (
        <MetconGeneratorModal
          isOpen={true}
          onClose={() => setShowMetconGenerator(false)}
          onStartSession={() => onStartSession()}
          onCustomize={metconLog => {
            setCustomizingMetcon(metconLog);
          }}
        />
      )}

      {/* Metcon Customizer Modal */}
      {customizingMetcon && (
        <MetconCustomizerModal
          isOpen={true}
          currentMetcon={customizingMetcon}
          onClose={() => setCustomizingMetcon(null)}
          onApply={finalMetcon => {
            startMetconWorkout(finalMetcon);
            setCustomizingMetcon(null);
            onStartSession();
          }}
        />
      )}

      {/* In-app Reset Routines Confirmation Modal */}
      {showResetRoutinesConfirm && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-zinc-900 border border-zinc-800 rounded-3xl p-5 w-full max-w-sm shadow-2xl space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-amber-500/20 text-amber-400 flex items-center justify-center mx-auto">
              <RotateCcw className="w-6 h-6" />
            </div>

            <div className="text-center">
              <h3 className="text-base font-bold text-white">
                Ripristina Schede Originali?
              </h3>
              <p className="text-xs text-zinc-400 mt-1 leading-relaxed">
                Vuoi ripristinare tutte le schede settimanali ai valori originali descritti nel documento PDF? Le schede personalizzate aggiunte verranno rimosse.
              </p>
            </div>

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowResetRoutinesConfirm(false)}
                className="flex-1 py-3 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 rounded-2xl text-xs font-bold"
              >
                Annulla
              </button>
              <button
                type="button"
                onClick={() => {
                  resetRoutinesToDefault();
                  setShowResetRoutinesConfirm(false);
                }}
                className="flex-1 py-3 bg-amber-500 hover:bg-amber-400 text-zinc-950 rounded-2xl text-xs font-bold"
              >
                Sì, Ripristina
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
