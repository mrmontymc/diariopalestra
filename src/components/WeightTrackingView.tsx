import React, { useState } from 'react';
import { useWorkout } from '../context/WorkoutContext';
import { estimate1RM } from '../utils/progression';
import {
  estimateBodyweightAware1RM,
  getBodyweightBiomechanics,
  isBodyweightVariant
} from '../utils/bodyweight';
import { EditableNumberInput } from './EditableNumberInput';
import {
  Trophy,
  Search,
  Calendar,
  ChevronDown,
  ChevronUp,
  Edit2,
  RotateCcw,
  CheckCircle2,
  X
} from 'lucide-react';

export const WeightTrackingView: React.FC = () => {
  const { variants, variantWeights, recordExerciseSetWeight, resetAllPRs, userProfile } = useWorkout();
  const [selectedMuscle, setSelectedMuscle] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedVariantId, setExpandedVariantId] = useState<string | null>(null);

  const [showResetPRsModal, setShowResetPRsModal] = useState(false);
  const [resetSuccessBanner, setResetSuccessBanner] = useState(false);

  const [manualLogModal, setManualLogModal] = useState<{
    variantId: string;
    variantName: string;
    weight: number;
    reps: number;
  } | null>(null);

  const muscleFilters: { label: string; value: string }[] = [
    { label: 'Tutti', value: 'all' },
    { label: 'Corpo libero', value: 'corpo_libero' },
    { label: 'Gambe', value: 'gambe' },
    { label: 'Petto', value: 'petto' },
    { label: 'Dorso', value: 'dorso' },
    { label: 'Spalle', value: 'spalle' },
    { label: 'Glutei', value: 'glutei' },
    { label: 'Braccia', value: 'braccia' },
    { label: 'Core', value: 'core' },
    { label: 'Funzionali', value: 'funzionale' },
    { label: 'Cardio', value: 'cardio' }
  ];

  const filteredVariants = variants.filter(v => {
    const q = searchQuery.trim().toLowerCase();
    const matchesSearch =
      !q ||
      v.name.toLowerCase().includes(q) ||
      v.parentPattern.toLowerCase().includes(q) ||
      v.equipment.toLowerCase().includes(q) ||
      v.category.toLowerCase().includes(q);

    if (!matchesSearch) return false;
    if (selectedMuscle === 'all') return true;
    if (selectedMuscle === 'corpo_libero') return isBodyweightVariant(v);
    if (selectedMuscle === 'funzionale') return v.category === 'funzionale' || v.parentPattern === 'thruster' || v.parentPattern === 'functional';
    if (selectedMuscle === 'cardio') return v.category === 'cardio' || v.equipment === 'air_bike' || v.equipment === 'skierg' || v.equipment === 'vogatore' || v.equipment === 'tapis_roulant';
    if (selectedMuscle === 'core') return v.muscleGroup === 'core' || v.parentPattern === 'core';
    if (selectedMuscle === 'glutei') return v.muscleGroup === 'glutei' || v.muscleGroup === 'catena_posteriore';
    return v.muscleGroup === selectedMuscle;
  });

  const handleSaveManualLog = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualLogModal) return;
    recordExerciseSetWeight(manualLogModal.variantId, manualLogModal.weight, manualLogModal.reps);
    setManualLogModal(null);
  };

  const handleConfirmResetAllPRs = () => {
    resetAllPRs();
    setShowResetPRsModal(false);
    setResetSuccessBanner(true);
    setTimeout(() => {
      setResetSuccessBanner(false);
    }, 3500);
  };

  return (
    <div className="space-y-4 pb-28 pt-4 px-4 max-w-lg mx-auto">
      {/* Unboxed Editorial Header */}
      <div className="flex items-baseline justify-between gap-2">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight text-white">
            Pesi & PR
          </h1>
          <p className="text-xs text-zinc-400 mt-0.5 tabular-nums">
            {filteredVariants.length} esercizi · massimali e carichi recenti
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowResetPRsModal(true)}
          className="h-8 px-2.5 rounded-lg bg-zinc-900 hover:bg-red-500/10 border border-zinc-800 hover:border-red-500/30 text-zinc-400 hover:text-red-400 text-xs font-medium flex items-center gap-1.5 transition-colors shrink-0"
          title="Azzera tutti i PR a zero"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Azzera PR</span>
        </button>
      </div>

      {resetSuccessBanner && (
        <div className="p-3 bg-emerald-500/10 border border-emerald-500/30 rounded-xl flex items-center gap-2 text-xs text-emerald-300">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>Tutti i PR e carichi sono stati azzerati a 0 kg.</span>
        </div>
      )}

      {/* Search & Muscle Filter Strip */}
      <div className="space-y-2.5">
        <div className="relative">
          <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            placeholder="Cerca esercizio (Squat, Panca, Trazioni...)"
            value={searchQuery}
            onFocus={e => e.currentTarget.select()}
            onChange={e => setSearchQuery(e.target.value)}
            className="w-full h-10 bg-zinc-900 border border-zinc-800 rounded-xl pl-10 pr-9 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500/70 transition-colors"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-zinc-500 hover:text-white"
              aria-label="Cancella ricerca"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none py-0.5">
          {muscleFilters.map(filter => (
            <button
              key={filter.value}
              type="button"
              onClick={() => setSelectedMuscle(filter.value)}
              className={`h-8 px-3 rounded-lg text-xs font-medium whitespace-nowrap transition-colors shrink-0 ${
                selectedMuscle === filter.value
                  ? 'bg-emerald-500 text-zinc-950 font-semibold'
                  : 'bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {filter.label}
            </button>
          ))}
        </div>
      </div>

      {/* Streamlined Single-Elevation Exercise Cards */}
      <div className="space-y-2.5">
        {filteredVariants.map(variant => {
          const stats = variantWeights[variant.id];
          const prWeight = stats?.maxWeightKg || 0;
          const lastWeight = stats?.lastUsedWeightKg || 0;
          const lastReps = stats?.lastUsedReps || 0;
          const isBw = isBodyweightVariant(variant);
          const bioLast = isBw ? getBodyweightBiomechanics(variant, lastWeight, userProfile) : null;
          const bioPr = isBw ? getBodyweightBiomechanics(variant, prWeight, userProfile) : null;
          const estimated1RM = isBw
            ? lastReps > 0
              ? estimateBodyweightAware1RM(variant, lastWeight, lastReps, userProfile)
              : 0
            : estimate1RM(lastWeight, lastReps);
          const isExpanded = expandedVariantId === variant.id;
          const hasHistory = stats && stats.history && stats.history.length > 0;
          const unitLabel =
            variant.defaultUnit === 'secondi'
              ? 's'
              : variant.defaultUnit === 'calorie'
              ? 'cal'
              : variant.defaultUnit === 'metri'
              ? 'm'
              : variant.defaultUnit === 'kg_lato'
              ? 'kg/l'
              : 'kg';

          return (
            <div
              key={variant.id}
              className="bg-zinc-900 border border-zinc-800/90 rounded-2xl p-3.5 transition-colors"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <h2 className="text-sm font-semibold text-white truncate">
                    {variant.name}
                  </h2>
                  <p className="text-[11px] text-zinc-500 capitalize truncate mt-0.5">
                    <span className={variant.category === 'fondamentale' ? 'text-emerald-400/90' : 'text-amber-400/90'}>
                      {variant.category}
                    </span>
                    {' · '}
                    {isBw
                      ? `Corpo libero (~${bioLast?.bodyMassMovedKg}kg su ${userProfile.weightKg}kg)`
                      : variant.equipment.replace('_', ' ')}
                    {' · '}
                    {variant.muscleGroup.replace('_', ' ')}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    setManualLogModal({
                      variantId: variant.id,
                      variantName: variant.name,
                      weight: isBw ? lastWeight : (lastWeight || 20),
                      reps: lastReps || (isBw ? 10 : 5)
                    })
                  }
                  className="h-8 px-2.5 text-zinc-300 hover:text-emerald-400 bg-zinc-800/80 hover:bg-zinc-800 rounded-lg text-xs font-medium flex items-center gap-1 shrink-0 transition-colors"
                  title="Aggiorna carico"
                >
                  <Edit2 className="w-3 h-3" />
                  <span>Modifica</span>
                </button>
              </div>

              {/* Clean Hairline 3-Column KPI Strip */}
              <div className="grid grid-cols-3 divide-x divide-zinc-800 mt-3 pt-2.5 border-t border-zinc-800/80 text-center tabular-nums">
                <div className="px-1">
                  <div className="text-[10px] text-amber-400/90 font-medium flex items-center justify-center gap-1">
                    <Trophy className="w-2.5 h-2.5" />
                    <span>{isBw ? 'Max Tot.' : 'PR'}</span>
                  </div>
                  <div className="text-sm font-bold font-mono text-white mt-0.5">
                    {isBw
                      ? prWeight > 0
                        ? `${bioPr?.effectiveLoadKg} kg`
                        : hasHistory
                        ? `${bioPr?.bodyMassMovedKg} kg`
                        : `${bioPr?.bodyMassMovedKg} kg`
                      : prWeight > 0
                      ? `${prWeight} ${unitLabel}`
                      : '--'}
                  </div>
                </div>

                <div className="px-1">
                  <div className="text-[10px] text-zinc-500 font-medium">
                    {isBw ? 'Zavorra / Tot.' : 'Ultimo'}
                  </div>
                  <div className="text-sm font-bold font-mono text-emerald-400 mt-0.5">
                    {isBw
                      ? lastWeight > 0
                        ? `+${lastWeight}kg (${bioLast?.effectiveLoadKg}kg)`
                        : `0kg (${bioLast?.bodyMassMovedKg}kg)`
                      : lastWeight > 0
                      ? `${lastWeight} ${unitLabel}`
                      : '--'}
                  </div>
                </div>

                <div className="px-1">
                  <div className="text-[10px] text-zinc-500 font-medium">
                    {variant.defaultUnit === 'kg' || variant.defaultUnit === 'kg_lato' || (isBw && !bioLast?.isIsometric && variant.category !== 'cardio')
                      ? '1RM stim.'
                      : 'Ripetizioni'}
                  </div>
                  <div className="text-sm font-bold font-mono text-zinc-300 mt-0.5">
                    {variant.defaultUnit === 'kg' || variant.defaultUnit === 'kg_lato' || (isBw && !bioLast?.isIsometric && variant.category !== 'cardio')
                      ? (estimated1RM > 0 ? `${estimated1RM} kg` : '--')
                      : (lastReps > 0 ? `${lastReps} rip` : '--')}
                  </div>
                </div>
              </div>

              {/* Collapsible Details & History */}
              <button
                type="button"
                onClick={() => setExpandedVariantId(isExpanded ? null : variant.id)}
                className="w-full mt-2.5 pt-2 border-t border-zinc-800/70 flex items-center justify-between text-[11px] text-zinc-500 hover:text-zinc-300 transition-colors"
              >
                <span className="truncate">
                  Dettagli & storico ({stats?.history?.length || 0})
                </span>
                {isExpanded ? <ChevronUp className="w-3.5 h-3.5 shrink-0" /> : <ChevronDown className="w-3.5 h-3.5 shrink-0" />}
              </button>

              {isExpanded && (
                <div className="mt-2.5 pt-2.5 border-t border-zinc-800/60 space-y-2.5">
                  <p className="text-xs text-zinc-400 leading-relaxed">
                    <span className="text-zinc-200 font-medium">Regola: </span>
                    {variant.progressionRule}
                  </p>

                  {hasHistory ? (
                    <div className="divide-y divide-zinc-800/60">
                      {stats.history.map((h, i) => (
                        <div
                          key={i}
                          className="py-1.5 first:pt-0 last:pb-0 flex items-center justify-between text-xs tabular-nums"
                        >
                          <span className="text-zinc-400 flex items-center gap-1.5">
                            <Calendar className="w-3 h-3 text-zinc-600" />
                            {new Date(h.date).toLocaleDateString('it-IT')}
                          </span>
                          <div className="flex items-center gap-3 font-mono">
                            <span className="font-semibold text-emerald-400">
                              {h.maxWeight} kg
                            </span>
                            <span className="text-zinc-500 text-[11px]">
                              Vol {h.volumeKg}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="text-xs text-zinc-500 py-1">
                      Nessuna seduta ancora registrata.
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Manual Weight Update Modal */}
      {manualLogModal && (() => {
        const modalVar = variants.find(v => v.id === manualLogModal.variantId);
        const modalIsBw = modalVar ? isBodyweightVariant(modalVar) : false;
        const modalBio = modalIsBw && modalVar
          ? getBodyweightBiomechanics(modalVar, manualLogModal.weight, userProfile)
          : null;
        return (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-zinc-900 border border-zinc-800 rounded-3xl p-5 w-full max-w-sm shadow-2xl">
            <h3 className="text-base font-bold text-white mb-1">
              Aggiorna Carico & PR
            </h3>
            <p className="text-xs text-zinc-400 mb-4">
              {manualLogModal.variantName}
            </p>

            <form onSubmit={handleSaveManualLog} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-zinc-400 mb-1">
                  {modalIsBw ? 'Zavorra aggiuntiva (kg · 0 = solo corpo libero)' : 'Carico sollevato (kg)'}
                </label>
                {modalIsBw && modalBio && (
                  <p className="text-[11px] text-emerald-400/90 mb-2 font-mono tabular-nums">
                    Carico atleta ~{modalBio.bodyMassMovedKg}kg → Tot. effettivo {modalBio.effectiveLoadKg} kg
                  </p>
                )}
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setManualLogModal(prev => (prev ? { ...prev, weight: Math.max(0, prev.weight - 2.5) } : null))
                    }
                    className="w-10 h-10 rounded-xl bg-zinc-800 hover:bg-zinc-700 font-bold text-white"
                  >
                    -
                  </button>
                  <EditableNumberInput
                    min={0}
                    max={500}
                    allowDecimal={true}
                    allowEmptyZero={true}
                    autoFocus={true}
                    value={manualLogModal.weight}
                    onChange={val =>
                      setManualLogModal(prev => (prev ? { ...prev, weight: val } : null))
                    }
                    ariaLabel="Carico sollevato in kg"
                    className="flex-1 bg-zinc-800 border border-zinc-700 rounded-xl py-2 px-3 text-center text-lg font-bold font-mono text-white focus:outline-none focus:border-emerald-500"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setManualLogModal(prev => (prev ? { ...prev, weight: prev.weight + 2.5 } : null))
                    }
                    className="w-10 h-10 rounded-xl bg-zinc-800 hover:bg-zinc-700 font-bold text-white"
                  >
                    +
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-400 mb-1">
                  Ripetizioni eseguite
                </label>
                <EditableNumberInput
                  min={1}
                  max={200}
                  fallbackValue={5}
                  value={manualLogModal.reps}
                  onChange={val =>
                    setManualLogModal(prev => (prev ? { ...prev, reps: val } : null))
                  }
                  ariaLabel="Ripetizioni eseguite"
                  className="w-full bg-zinc-800 border border-zinc-700 rounded-xl py-2 px-3 text-center text-sm font-bold font-mono text-white focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setManualLogModal(null)}
                  className="flex-1 py-2.5 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 rounded-xl text-xs font-bold"
                >
                  Annulla
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 bg-emerald-500 hover:bg-emerald-400 text-zinc-950 rounded-xl text-xs font-bold"
                >
                  Salva nel Tracker
                </button>
              </div>
            </form>
          </div>
        </div>
        );
      })()}

      {/* Reset All PRs In-App Confirmation Modal */}
      {showResetPRsModal && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in">
          <div className="bg-zinc-900 border border-zinc-800 rounded-3xl p-5 w-full max-w-sm shadow-2xl space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-red-500/20 text-red-400 flex items-center justify-center mx-auto">
              <RotateCcw className="w-6 h-6" />
            </div>

            <div className="text-center">
              <h3 className="text-base font-bold text-white">
                Azzera Tutti i Record (PR)?
              </h3>
              <p className="text-xs text-zinc-400 mt-1.5 leading-relaxed">
                Questa operazione imposterà a <strong className="text-red-400">0 kg</strong> tutti i massimali (PR) e i carichi salvati per ogni esercizio nel database.
              </p>
              <div className="mt-3 p-2.5 bg-zinc-950/80 rounded-2xl border border-zinc-800 text-[11px] text-zinc-400 text-left">
                <span className="text-zinc-200 font-semibold block mb-0.5">• I nuovi allenamenti</span>
                partiranno da zero (o dal solo bilanciere vuoto da 20 kg).
                <span className="text-zinc-200 font-semibold block mt-1">• Lo storico sedute</span>
                precedenti resta archiviato per consultazione.
              </div>
            </div>

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowResetPRsModal(false)}
                className="flex-1 py-3 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 rounded-2xl text-xs font-bold"
              >
                Annulla
              </button>
              <button
                type="button"
                onClick={handleConfirmResetAllPRs}
                className="flex-1 py-3 bg-red-500 hover:bg-red-400 text-white font-bold rounded-2xl text-xs shadow-lg shadow-red-500/20"
              >
                Sì, Azzera PR a Zero
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
