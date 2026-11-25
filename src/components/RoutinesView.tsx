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
    <div className="space-y-4 pb-28 pt-4 px-4 max-w-lg mx-auto">
      {/* Unboxed Editorial Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight text-white">
            Schede
          </h1>
          <p className="text-xs text-zinc-400 mt-0.5 tabular-nums">
            {routines.length} sedute settimanali
          </p>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setShowResetRoutinesConfirm(true)}
            className="w-9 h-9 text-zinc-500 hover:text-zinc-200 rounded-xl hover:bg-zinc-900 border border-zinc-800/80 flex items-center justify-center transition-colors"
            title="Ripristina schede originali PDF"
            aria-label="Ripristina schede originali"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setShowRoutineCreator(true)}
            className="h-9 px-3 bg-emerald-500 hover:bg-emerald-400 active:scale-[0.98] text-zinc-950 font-bold text-xs rounded-xl flex items-center gap-1.5 transition-all"
          >
            <Plus className="w-4 h-4 stroke-[2.5]" />
            <span>Nuova</span>
          </button>
        </div>
      </div>

      {/* Compact 2-Column Tool Strip: WOD Catalog & Metcon Generator */}
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => setShowNavySealModal(true)}
          className="h-11 px-3 bg-zinc-900 hover:bg-zinc-800/90 border border-amber-500/30 rounded-xl flex items-center gap-2.5 text-left transition-colors"
        >
          <div className="w-7 h-7 rounded-lg bg-amber-500/15 text-amber-400 flex items-center justify-center shrink-0">
            <Shield className="w-3.5 h-3.5" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-semibold text-white truncate">
              Catalogo WOD
            </div>
            <div className="text-[10px] text-zinc-400 truncate tabular-nums">
              {ALL_CROSSFIT_WODS.length} CrossFit & {NAVY_SEAL_WORKOUTS.length} SEAL
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setShowMetconGenerator(true)}
          className="h-11 px-3 bg-zinc-900 hover:bg-zinc-800/90 border border-orange-500/30 rounded-xl flex items-center gap-2.5 text-left transition-colors"
        >
          <div className="w-7 h-7 rounded-lg bg-orange-500/15 text-orange-400 flex items-center justify-center shrink-0">
            <Dices className="w-3.5 h-3.5" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-semibold text-white truncate">
              Genera Metcon
            </div>
            <div className="text-[10px] text-zinc-400 truncate">
              AMRAP · EMOM · 9-15'
            </div>
          </div>
        </button>
      </div>

      {/* Slim Inline Volleyball Toggle Rule */}
      <div className="px-3.5 py-2.5 bg-zinc-900/70 border border-zinc-800/80 rounded-2xl flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-xs font-medium text-zinc-200">
            <Sparkles className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span className="truncate">Regola Pallavolo (Ven/Sab)</span>
          </div>
          <p className="text-[11px] text-zinc-500 truncate mt-0.5">
            Alleggerisce Squat e Hip Thrust al sabato (-20%)
          </p>
        </div>
        <label className="relative inline-flex items-center cursor-pointer shrink-0">
          <input
            type="checkbox"
            checked={playedVolleyballFriday}
            onChange={e => setPlayedVolleyballFriday(e.target.checked)}
            className="sr-only peer"
          />
          <div className="w-[42px] h-[24px] bg-zinc-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-[18px] after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-[20px] after:w-[20px] after:shadow-[0_2px_4px_rgba(0,0,0,0.28)] after:transition-transform after:duration-200 peer-checked:bg-amber-500 apple3d:bg-slate-300 apple3d:shadow-inner"></div>
        </label>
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
              className={`border rounded-2xl p-4 transition-colors ${
                isRest
                  ? 'bg-zinc-900/45 border-zinc-800/70'
                  : isCustomAdded
                  ? 'bg-zinc-900 border-emerald-500/30'
                  : 'bg-zinc-900 border-zinc-800/90'
              }`}
            >
              {/* Routine Header */}
              <div className="flex items-start justify-between gap-2">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5 text-[11px] font-medium flex-wrap">
                    <span className={isRest ? 'text-zinc-500' : 'text-emerald-400'}>
                      {routine.dayLabel}
                    </span>
                    {routine.orderCode && (
                      <span className="text-zinc-500">· {routine.orderCode}</span>
                    )}
                    {isCustomAdded && (
                      <span className="text-cyan-400">· Personale</span>
                    )}
                  </div>

                  <h2 className="text-base font-semibold text-white truncate mt-0.5">
                    {routine.title}
                  </h2>
                  {routine.subtitle && (
                    <p className="text-xs text-zinc-400 truncate mt-0.5">
                      {routine.subtitle}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-0.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => duplicateRoutine(routine.id)}
                    className="w-8 h-8 text-zinc-400 hover:text-emerald-400 rounded-lg hover:bg-zinc-800 flex items-center justify-center transition-colors"
                    title="Duplica scheda"
                    aria-label={`Duplica ${routine.title}`}
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingRoutine(routine)}
                    className="w-8 h-8 text-zinc-400 hover:text-white rounded-lg hover:bg-zinc-800 flex items-center justify-center transition-colors"
                    title="Modifica struttura scheda"
                    aria-label={`Modifica ${routine.title}`}
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>
                  {routines.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        setConfirmDeleteRoutineId(isConfirmingDelete ? null : routine.id)
                      }
                      className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors ${
                        isConfirmingDelete
                          ? 'bg-red-500/20 text-red-400'
                          : isCustomAdded
                          ? 'text-red-400/80 hover:text-red-400 hover:bg-red-500/10'
                          : 'text-zinc-500 hover:text-red-400 hover:bg-red-500/10'
                      }`}
                      title="Elimina scheda"
                      aria-label={`Elimina ${routine.title}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {/* Inline Delete Confirmation Banner */}
              {isConfirmingDelete && (
                <div className="mt-3 p-3 bg-red-950/35 border border-red-500/35 rounded-xl space-y-2">
                  <div className="flex items-center gap-2 text-xs font-medium text-red-200">
                    <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
                    <span>Eliminare definitivamente "{routine.title}"?</span>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteRoutineId(null)}
                      className="flex-1 py-1.5 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 rounded-lg text-xs font-medium"
                    >
                      Annulla
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        deleteRoutine(routine.id);
                        setConfirmDeleteRoutineId(null);
                      }}
                      className="flex-1 py-1.5 bg-red-500 hover:bg-red-400 text-white rounded-lg text-xs font-semibold"
                    >
                      Elimina
                    </button>
                  </div>
                </div>
              )}

              {/* Hairline Exercise Preview List (Single Elevation — No Box-in-Box) */}
              {!isRest ? (
                <>
                  <div className="mt-3 pt-2.5 border-t border-zinc-800/80 divide-y divide-zinc-800/60">
                    {standaloneBlocks.map((block, bIdx) => (
                      <div key={block.id} className="py-1.5 first:pt-0 text-xs flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-[10px] font-mono font-semibold text-violet-400 shrink-0 w-4">
                            S{bIdx + 1}
                          </span>
                          <span className="text-zinc-200 truncate">{block.label}</span>
                        </div>
                        <span className="text-[11px] font-mono text-zinc-400 tabular-nums shrink-0">
                          {block.targetSets}×{block.targetReps}
                        </span>
                      </div>
                    ))}

                    {routine.superSets.map(pair => (
                      <div key={pair.id} className="py-1.5 first:pt-0 text-xs flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-[10px] font-mono font-semibold text-emerald-400 shrink-0 w-4">
                            {pair.code}
                          </span>
                          <span className="text-zinc-200 truncate">
                            {pair.primary.label.split('(')[0].trim()} + {pair.secondary.label.split('(')[0].trim()}
                          </span>
                        </div>
                        <span className="text-[11px] font-mono text-zinc-400 tabular-nums shrink-0">
                          {pair.targetRounds}×{pair.primary.targetReps.replace('4×', '').replace('3×', '')}
                        </span>
                      </div>
                    ))}

                    {routine.metcon && (
                      <div className="py-1.5 flex items-center justify-between gap-2 text-xs text-orange-400">
                        <span className="flex items-center gap-1.5 truncate">
                          <Flame className="w-3 h-3 shrink-0" />
                          <span className="truncate">{routine.metcon.title}</span>
                        </span>
                        <span className="text-[11px] font-mono text-zinc-400 tabular-nums shrink-0">
                          {Math.round((routine.metcon.timeCapSec || routine.metcon.durationSec || 600) / 60)}'
                        </span>
                      </div>
                    )}

                    {routine.cardio && (
                      <div className="py-1.5 flex items-center justify-between gap-2 text-xs text-cyan-400">
                        <span className="truncate">{routine.cardio.title}</span>
                        <span className="text-[11px] font-mono text-zinc-400 tabular-nums shrink-0">
                          {routine.cardio.durationMin}'
                        </span>
                      </div>
                    )}

                    {standaloneBlocks.length === 0 &&
                      routine.superSets.length === 0 &&
                      !routine.metcon &&
                      !routine.cardio && (
                        <div className="text-xs text-zinc-500 py-1 flex items-center gap-1.5">
                          <Dumbbell className="w-3.5 h-3.5" />
                          <span>Scheda vuota — tocca modifica per aggiungere blocchi</span>
                        </div>
                      )}
                  </div>

                  {/* Clean Action Row: Warmup + Start */}
                  <div className="mt-3 pt-2.5 border-t border-zinc-800/80 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedWarmupDayKey(routine.dayKey)}
                      className="h-10 px-3 bg-zinc-800/80 hover:bg-zinc-800 text-orange-300 rounded-xl text-xs font-medium flex items-center gap-1.5 shrink-0 transition-colors"
                      title="Vedi riscaldamento specifico"
                    >
                      <Flame className="w-3.5 h-3.5 text-orange-400" />
                      <span>Warm-up</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleStartWorkout(routine.id)}
                      className="flex-1 h-10 bg-emerald-500 hover:bg-emerald-400 active:scale-[0.99] text-zinc-950 font-bold rounded-xl text-xs flex items-center justify-center gap-1.5 transition-all"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      <span>Inizia seduta</span>
                    </button>
                  </div>
                </>
              ) : (
                <div className="mt-3 pt-2.5 border-t border-zinc-800/70 flex items-start gap-2.5 text-xs text-zinc-400">
                  <Coffee className="w-4 h-4 text-zinc-500 shrink-0 mt-0.5" />
                  <span className="leading-relaxed">{routine.description}</span>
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
