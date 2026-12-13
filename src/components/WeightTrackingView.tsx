import React, { useMemo, useState } from 'react';
import { useWorkout } from '../context/WorkoutContext';
import { useTabSectionState } from '../context/TabUiStateContext';
import { useToast } from '../context/ToastContext';
import { ExerciseVariant } from '../types/workout';
import { getBodyweightBiomechanics } from '../utils/bodyweight';
import { getBestEstimated1RMFromStats } from '../utils/weightStats';
import { isCustomVariant, isVariantArchived } from '../utils/exerciseSemantics';
import {
  buildVariantPresentation,
  formatHistoryDateLabel,
  isBodyweightStrengthVariant,
  isCardioWeightVariant,
  resolveExpandedHistoryPrimaryMetric
} from '../utils/weightTrackingPresentation';
import { EditableNumberInput } from './EditableNumberInput';
import { ExerciseFormModal, ExerciseFormPayload } from './ExerciseFormModal';
import { FilterChipsBar } from './ui/FilterChipsBar';
import { ConfirmDialog } from './ui/ConfirmDialog';
import { ModalCloseButton, ModalShell } from './ui/ModalShell';
import {
  clampNumericValue,
  getExerciseSetInputConstraints,
  stepNumericValue
} from '../utils/numericInputRules';
import {
  Trophy,
  Search,
  Calendar,
  ChevronDown,
  ChevronUp,
  Edit2,
  RotateCcw,
  CheckCircle2,
  AlertTriangle,
  X,
  Plus,
  Archive,
  Sliders
} from 'lucide-react';

export const WeightTrackingView: React.FC = () => {
  const {
    variants,
    variantWeights,
    sessionLogs,
    recordExerciseSetWeight,
    resetAllPRs,
    prsResetAt,
    userProfile,
    addVariant,
    updateCustomVariant,
    archiveVariant,
    restoreVariant
  } = useWorkout();
  const [tabUiState, setTabUiState] = useTabSectionState('pesi');
  const { showToast } = useToast();
  const { selectedMuscle, searchQuery, expandedVariantId } = tabUiState;
  const setSelectedMuscle = (next: string) => setTabUiState({ selectedMuscle: next });
  const setSearchQuery = (next: string) => setTabUiState({ searchQuery: next });
  const setExpandedVariantId = (next: string | null) => setTabUiState({ expandedVariantId: next });

  const [showResetPRsModal, setShowResetPRsModal] = useState(false);
  const [resetSuccessBanner, setResetSuccessBanner] = useState(false);
  const [showArchivedSection, setShowArchivedSection] = useState(false);
  const [exerciseFormState, setExerciseFormState] = useState<{
    isOpen: boolean;
    mode: 'create' | 'edit';
    variant?: ExerciseVariant;
  }>({
    isOpen: false,
    mode: 'create'
  });
  const [archiveConfirmTarget, setArchiveConfirmTarget] = useState<ExerciseVariant | null>(null);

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

  const matchesCurrentFilter = (v: ExerciseVariant): boolean => {
    const q = searchQuery.trim().toLowerCase();
    const matchesSearch =
      !q ||
      v.name.toLowerCase().includes(q) ||
      v.parentPattern.toLowerCase().includes(q) ||
      v.equipment.toLowerCase().includes(q) ||
      v.category.toLowerCase().includes(q);

    if (!matchesSearch) return false;
    if (selectedMuscle === 'all') return true;
    if (selectedMuscle === 'corpo_libero') return isBodyweightStrengthVariant(v);
    if (selectedMuscle === 'funzionale') {
      return v.category === 'funzionale' || v.parentPattern === 'thruster' || v.parentPattern === 'functional';
    }
    if (selectedMuscle === 'cardio') {
      return (
        isCardioWeightVariant(v) ||
        v.equipment === 'air_bike' ||
        v.equipment === 'skierg' ||
        v.equipment === 'vogatore' ||
        v.equipment === 'tapis_roulant'
      );
    }
    if (selectedMuscle === 'core') return v.muscleGroup === 'core' || v.parentPattern === 'core';
    if (selectedMuscle === 'glutei') return v.muscleGroup === 'glutei' || v.muscleGroup === 'catena_posteriore';
    return v.muscleGroup === selectedMuscle;
  };

  const filteredVariants = useMemo(
    () => variants.filter(v => !isVariantArchived(v) && matchesCurrentFilter(v)),
    [variants, searchQuery, selectedMuscle]
  );

  const allArchivedCustomVariants = useMemo(
    () => variants.filter(v => isCustomVariant(v) && isVariantArchived(v)),
    [variants]
  );

  const filteredArchivedVariants = useMemo(
    () => allArchivedCustomVariants.filter(matchesCurrentFilter),
    [allArchivedCustomVariants, searchQuery, selectedMuscle]
  );

  const hasVariantRecordedHistory = (variant: ExerciseVariant): boolean => {
    const stats = variantWeights[variant.id];
    if (stats) {
      if (Array.isArray(stats.history) && stats.history.length > 0) return true;
      if (
        typeof stats.maxWeightKg === 'number' &&
        Number.isFinite(stats.maxWeightKg) &&
        stats.maxWeightKg > 0
      ) {
        return true;
      }
      if (stats.lastUsedWeightKg !== null && stats.lastUsedWeightKg !== undefined) return true;
      if (stats.lastUsedReps !== null && stats.lastUsedReps !== undefined) return true;
      if (typeof stats.lastTrainedDate === 'string' && stats.lastTrainedDate.trim().length > 0) {
        return true;
      }
    }
    const cleanName = variant.name.trim().toLowerCase();
    return sessionLogs.some(sess =>
      sess.exerciseLogs.some(
        log => log.variantId === variant.id || log.variantName.trim().toLowerCase() === cleanName
      )
    );
  };

  const handleExerciseFormSubmit = (payload: ExerciseFormPayload) => {
    if (exerciseFormState.mode === 'edit' && exerciseFormState.variant) {
      const updated = updateCustomVariant({
        ...exerciseFormState.variant,
        ...payload
      });
      if (updated) {
        showToast({ tone: 'success', message: 'Esercizio personalizzato aggiornato' });
      }
    } else {
      addVariant(payload);
      showToast({ tone: 'success', message: 'Esercizio personalizzato salvato' });
    }
    setExerciseFormState({ isOpen: false, mode: 'create' });
  };

  const handleConfirmArchive = () => {
    if (!archiveConfirmTarget) return;
    const ok = archiveVariant(archiveConfirmTarget.id);
    setArchiveConfirmTarget(null);
    if (ok) {
      showToast({ tone: 'info', message: 'Esercizio archiviato' });
    }
  };

  const handleRestoreArchived = (variant: ExerciseVariant) => {
    const ok = restoreVariant(variant.id);
    if (ok) {
      showToast({
        tone: 'success',
        message: 'Esercizio ripristinato tra quelli disponibili'
      });
    }
  };

  const handleSaveManualLog = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualLogModal) return;
    const modalVar = variants.find(v => v.id === manualLogModal.variantId);
    let safeWeight = manualLogModal.weight;
    let safeReps = manualLogModal.reps;
    if (modalVar) {
      const modalStats = variantWeights[modalVar.id];
      const modalEst1RM = getBestEstimated1RMFromStats(modalStats, modalVar, userProfile, prsResetAt);
      const modalModel = buildVariantPresentation({
        variant: modalVar,
        stats: modalStats,
        userProfile,
        prsResetAt,
        estimated1RM: modalEst1RM
      });
      const modalConstraints = getExerciseSetInputConstraints({
        variant: modalVar,
        isFondamentale: modalVar.category === 'fondamentale',
        stepOverride: modalModel.manualModalConfig.weightStep,
        secondaryMin: 1
      });
      safeWeight = clampNumericValue(manualLogModal.weight, {
        ...modalConstraints.primary,
        allowDecimal: modalModel.manualModalConfig.allowDecimalWeight
      });
      safeReps = clampNumericValue(manualLogModal.reps, modalConstraints.secondary);
    }
    recordExerciseSetWeight(manualLogModal.variantId, safeWeight, safeReps);
    setManualLogModal(null);
  };

  const handleConfirmResetAllPRs = () => {
    resetAllPRs();
    setShowResetPRsModal(false);
    setResetSuccessBanner(true);
    showToast({
      tone: 'success',
      title: 'PR azzerati',
      message: 'Record e carichi correnti azzerati. Storico precedente archiviato.'
    });
    setTimeout(() => {
      setResetSuccessBanner(false);
    }, 3500);
  };

  return (
    <div className="space-y-4 pb-28 pt-4 px-4 max-w-lg mx-auto">
      {/* Unboxed Editorial Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight text-white">
            Pesi & PR
          </h1>
          <p className="text-xs text-zinc-400 mt-0.5 tabular-nums">
            {filteredVariants.length} esercizi · massimali e carichi recenti
          </p>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setExerciseFormState({ isOpen: true, mode: 'create' })}
            className="min-h-[44px] h-11 px-3 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300 text-xs font-bold flex items-center gap-1.5 transition-colors"
          >
            <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
            <span>Nuovo esercizio</span>
          </button>

          <button
            type="button"
            onClick={() => setShowResetPRsModal(true)}
            className="min-h-[44px] h-11 px-3 rounded-xl bg-zinc-900 hover:bg-red-500/10 border border-zinc-800 hover:border-red-500/30 text-zinc-400 hover:text-red-400 text-xs font-medium flex items-center gap-1.5 transition-colors"
            title="Azzera tutti i PR correnti"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Azzera PR</span>
          </button>
        </div>
      </div>

      {resetSuccessBanner && (
        <div className="p-3 bg-emerald-500/10 border border-emerald-500/30 rounded-xl flex items-center gap-2 text-xs text-emerald-300">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>Tutti i PR e carichi correnti sono stati azzerati. Lo storico precedente resta archiviato.</span>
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
            className="w-full h-11 bg-zinc-900 border border-zinc-800 rounded-xl pl-10 pr-11 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500/70 transition-colors"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="min-w-[44px] min-h-[44px] w-11 h-11 absolute right-0 top-1/2 -translate-y-1/2 flex items-center justify-center text-zinc-500 hover:text-white rounded-xl"
              aria-label="Cancella ricerca"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <FilterChipsBar
          ariaLabel="Filtra per gruppo muscolare o categoria"
          mode="single"
          layout="scroll"
          items={muscleFilters.map(f => ({ id: f.value, label: f.label }))}
          value={selectedMuscle}
          onChange={setSelectedMuscle}
        />
      </div>

      {/* Streamlined Single-Elevation Exercise Cards */}
      <div className="space-y-2.5">
        {filteredVariants.length === 0 ? (
          <div className="bg-zinc-900 border border-zinc-800/90 rounded-2xl p-6 text-center space-y-3">
            <p className="text-xs text-zinc-300 font-medium">
              {searchQuery.trim().length > 0 && selectedMuscle !== 'all'
                ? `Nessun esercizio trovato per "${searchQuery.trim()}" nel filtro selezionato.`
                : searchQuery.trim().length > 0
                ? `Nessun esercizio corrispondente alla ricerca "${searchQuery.trim()}".`
                : 'Nessun esercizio disponibile per il filtro selezionato.'}
            </p>
            <div className="flex items-center justify-center gap-2">
              {searchQuery.trim().length > 0 && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="min-h-[44px] h-11 px-3.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-xs font-medium text-zinc-200 transition-colors"
                >
                  Cancella ricerca
                </button>
              )}
              {selectedMuscle !== 'all' && (
                <button
                  type="button"
                  onClick={() => setSelectedMuscle('all')}
                  className="min-h-[44px] h-11 px-3.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-xs font-medium text-emerald-300 transition-colors"
                >
                  Mostra tutti i filtri
                </button>
              )}
            </div>
          </div>
        ) : (
          filteredVariants.map(variant => {
            const stats = variantWeights[variant.id];
            const estimated1RM = getBestEstimated1RMFromStats(stats, variant, userProfile, prsResetAt);
            const model = buildVariantPresentation({
              variant,
              stats,
              userProfile,
              prsResetAt,
              estimated1RM,
              sessionLogs
            });
            const isExpanded = expandedVariantId === variant.id;
            const totalStoredHistoryCount = stats?.history?.length || 0;

            const isCustom = isCustomVariant(variant);
            const isArchived = isVariantArchived(variant);

            return (
              <article
                key={variant.id}
                aria-label={variant.name}
                className="bg-zinc-900 border border-zinc-800/90 rounded-2xl p-3.5 transition-colors"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <h2 className="text-sm font-semibold text-white truncate">
                        {variant.name}
                      </h2>
                      {isCustom && (
                        <span className="px-1.5 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-[10px] font-bold shrink-0">
                          Personalizzato
                        </span>
                      )}
                      {isArchived && (
                        <span className="px-1.5 py-0.5 rounded-md bg-amber-500/15 border border-amber-500/35 text-amber-300 text-[10px] font-bold shrink-0">
                          Archiviato
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-zinc-500 truncate mt-0.5">
                      <span
                        className={`capitalize ${
                          variant.category === 'fondamentale' ? 'text-emerald-400/90' : 'text-amber-400/90'
                        }`}
                      >
                        {variant.category}
                      </span>
                      {' · '}
                      {model.subtitleText.slice(variant.category.length + 3)}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      setManualLogModal({
                        variantId: variant.id,
                        variantName: variant.name,
                        weight: model.manualModalConfig.initialWeight,
                        reps: model.manualModalConfig.initialReps
                      })
                    }
                    className="min-h-[44px] h-11 px-3 text-zinc-300 hover:text-emerald-400 bg-zinc-800/80 hover:bg-zinc-800 rounded-xl text-xs font-medium flex items-center gap-1.5 shrink-0 transition-colors"
                    title="Aggiorna carico"
                  >
                    <Edit2 className="w-3.5 h-3.5" />
                    <span>Modifica</span>
                  </button>
                </div>

                {isCustom && (
                  <div className="flex items-center justify-end gap-1.5 mt-2">
                    <button
                      type="button"
                      onClick={() =>
                        setExerciseFormState({
                          isOpen: true,
                          mode: 'edit',
                          variant
                        })
                      }
                      className="min-h-[36px] px-2.5 py-1 rounded-xl bg-zinc-800/80 hover:bg-zinc-800 border border-zinc-700/80 text-zinc-300 hover:text-white text-[11px] font-semibold inline-flex items-center gap-1 transition-colors"
                    >
                      <Sliders className="w-3 h-3" />
                      <span>Modifica esercizio</span>
                    </button>
                    {!isArchived ? (
                      <button
                        type="button"
                        onClick={() => setArchiveConfirmTarget(variant)}
                        className="min-h-[36px] px-2.5 py-1 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 text-amber-300 text-[11px] font-semibold inline-flex items-center gap-1 transition-colors"
                      >
                        <Archive className="w-3 h-3" />
                        <span>Archivia</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleRestoreArchived(variant)}
                        className="min-h-[36px] px-2.5 py-1 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300 text-[11px] font-bold inline-flex items-center gap-1 transition-colors"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Ripristina</span>
                      </button>
                    )}
                  </div>
                )}

                {/* Clean Hairline 3-Column KPI Strip */}
                <div className="grid grid-cols-3 divide-x divide-zinc-800 mt-3 pt-2.5 border-t border-zinc-800/80 text-center tabular-nums">
                  <div className="px-1">
                    <div className="text-[10px] text-amber-400/90 font-medium flex items-center justify-center gap-1">
                      <Trophy className="w-2.5 h-2.5" />
                      <span>{model.kpi1Label}</span>
                    </div>
                    <div className="text-sm font-bold font-mono text-white mt-0.5">
                      {model.kpi1Value}
                    </div>
                    {model.kpi1SubLabel && (
                      <div className="text-[10px] text-zinc-500 mt-0.5">{model.kpi1SubLabel}</div>
                    )}
                  </div>

                  <div className="px-1">
                    <div className="text-[10px] text-zinc-500 font-medium">
                      {model.kpi2Label}
                    </div>
                    <div className="text-sm font-bold font-mono text-emerald-400 mt-0.5">
                      {model.kpi2Value}
                    </div>
                    {model.kpi2SubLabel && (
                      <div className="text-[10px] text-zinc-500 mt-0.5">{model.kpi2SubLabel}</div>
                    )}
                  </div>

                  <div className="px-1">
                    <div className="text-[10px] text-zinc-500 font-medium">
                      {model.kpi3Label}
                    </div>
                    <div className="text-sm font-bold font-mono text-zinc-300 mt-0.5">
                      {model.kpi3Value}
                    </div>
                  </div>
                </div>

                {/* Explicit Performance Status & Last Session Context */}
                {(model.statusMessage || model.lastPerformanceLine) && (
                  <div className="mt-2 pt-2 border-t border-zinc-800/50 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[11px] tabular-nums">
                    {model.lastPerformanceLine && (
                      <span className="text-zinc-400">{model.lastPerformanceLine}</span>
                    )}
                    {model.statusMessage && (
                      <span
                        className={
                          model.state === 'preserved_only'
                            ? 'text-amber-400/90 font-medium'
                            : model.state === 'recorded_no_1rm'
                            ? 'text-zinc-400'
                            : 'text-zinc-500'
                        }
                      >
                        {model.statusMessage}
                      </span>
                    )}
                  </div>
                )}

                {/* Collapsible Details & History */}
                <button
                  type="button"
                  onClick={() => setExpandedVariantId(isExpanded ? null : variant.id)}
                  className="w-full min-h-[44px] mt-2.5 pt-2 border-t border-zinc-800/70 flex items-center justify-between text-[11px] text-zinc-500 hover:text-zinc-300 transition-colors"
                >
                  <span className="truncate">
                    {model.preservedHistoryCount > 0 && model.activeHistoryCount > 0
                      ? `Dettagli & storico (${totalStoredHistoryCount} · ${model.preservedHistoryCount} escluse dai PR)`
                      : model.preservedHistoryCount > 0
                      ? `Dettagli & storico (${totalStoredHistoryCount} pre-reset/arch.)`
                      : model.isLegacyAggregateOnly
                      ? 'Dettagli & storico (legacy)'
                      : `Dettagli & storico (${totalStoredHistoryCount})`}
                  </span>
                  {isExpanded ? (
                    <ChevronUp className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                  )}
                </button>

                {isExpanded && (
                  <div className="mt-2.5 pt-2.5 border-t border-zinc-800/60 space-y-2.5">
                    <p className="text-xs text-zinc-400 leading-relaxed">
                      <span className="text-zinc-200 font-medium">Regola: </span>
                      {variant.progressionRule}
                    </p>

                    {model.classifiedHistory.length > 0 ? (
                      <div className="divide-y divide-zinc-800/60">
                        {model.classifiedHistory.map((item, i) => {
                          const vp = item.volumePresentation;
                          const primaryMetric = resolveExpandedHistoryPrimaryMetric(
                            item.entry,
                            vp.primaryMetricContext
                          );
                          const statusLabels: string[] = [];
                          if (primaryMetric.statusLabel) {
                            statusLabels.push(primaryMetric.statusLabel);
                          }
                          if (vp.statusLabel && !statusLabels.includes(vp.statusLabel)) {
                            statusLabels.push(vp.statusLabel);
                          }
                          const isCautionRow =
                            vp.tone === 'caution' ||
                            vp.snapshotStatus === 's3' ||
                            vp.kind === 's1_unresolved';
                          const hasSemanticSubline = Boolean(
                            statusLabels.length > 0 || vp.biometricsNote || vp.mixedBlocksNote
                          );

                          return (
                            <div
                              key={i}
                              className={`py-2 first:pt-0 last:pb-0 space-y-0.5 text-xs tabular-nums ${
                                !item.countsTowardCurrentKpis ? 'opacity-70' : ''
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-zinc-400 flex items-center gap-1.5">
                                  <Calendar className="w-3 h-3 text-zinc-600 shrink-0" />
                                  <span>{item.dateLabel}</span>
                                </span>
                                <div className="flex items-center gap-3 font-mono">
                                  <span
                                    aria-label={primaryMetric.ariaLabel}
                                    className={`font-semibold ${
                                      primaryMetric.isVerified && item.countsTowardCurrentKpis
                                        ? 'text-emerald-400'
                                        : isCautionRow
                                        ? 'text-amber-300'
                                        : 'text-zinc-300'
                                    }`}
                                  >
                                    {primaryMetric.text}
                                  </span>
                                  <span
                                    aria-label={vp.ariaLabel}
                                    className={`text-[11px] ${
                                      vp.tone === 'caution'
                                        ? 'text-amber-400/90'
                                        : vp.tone === 'neutral'
                                        ? 'text-zinc-500'
                                        : 'text-zinc-400'
                                    }`}
                                  >
                                    {vp.compactText}
                                  </span>
                                </div>
                              </div>
                              {hasSemanticSubline && (
                                <div
                                  className={`text-[10px] pl-4 flex flex-wrap items-center gap-x-2 gap-y-0.5 ${
                                    isCautionRow ? 'text-amber-400/90' : 'text-zinc-500'
                                  }`}
                                >
                                  {statusLabels.map((label, labelIdx) => (
                                    <span key={labelIdx} className="inline-flex items-center gap-1">
                                      {labelIdx === 0 && isCautionRow && (
                                        <AlertTriangle className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                                      )}
                                      <span>{label}</span>
                                    </span>
                                  ))}
                                  {vp.biometricsNote && <span>{vp.biometricsNote}</span>}
                                  {vp.mixedBlocksNote && <span>{vp.mixedBlocksNote}</span>}
                                </div>
                              )}
                              {item.noteLabel && (
                                <div className="text-[10px] text-amber-400/85 pl-4">
                                  {item.noteLabel}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    ) : model.isLegacyAggregateOnly && stats ? (
                      <div className="p-2.5 rounded-xl bg-zinc-950/70 border border-zinc-800/80 space-y-1 text-xs text-zinc-400">
                        <div className="font-medium text-amber-400/90">
                          Storico aggregato legacy (senza dettaglio singole sedute)
                        </div>
                        <div className="font-mono text-[11px] text-zinc-300 tabular-nums">
                          PR: {model.kpi1Value} · Ultimo: {model.kpi2Value}
                          {!model.isNonPonderableReps &&
                          model.lastReps !== null &&
                          model.lastReps > 0
                            ? ` × ${model.lastReps} ${model.isIsometric ? 's' : 'rip'}`
                            : ''}
                          {' · '}
                          {formatHistoryDateLabel(stats.lastTrainedDate)}
                        </div>
                      </div>
                    ) : (
                      <div className="text-xs text-zinc-500 py-1">
                        Nessuna prestazione registrata.
                      </div>
                    )}
                  </div>
                )}
              </article>
            );
          })
        )}
      {/* Archived Custom Variants Collapsible Section */}
      {allArchivedCustomVariants.length > 0 && (
        <section className="pt-2 space-y-2.5">
          <button
            type="button"
            aria-expanded={showArchivedSection}
            onClick={() => setShowArchivedSection(prev => !prev)}
            className="w-full min-h-[44px] px-4 py-2.5 rounded-2xl bg-zinc-900 border border-zinc-800 hover:border-zinc-700 text-xs font-bold text-zinc-300 flex items-center justify-between transition-colors"
          >
            <span className="inline-flex items-center gap-2">
              <Archive className="w-4 h-4 text-amber-400" />
              <span>Archiviati ({allArchivedCustomVariants.length})</span>
            </span>
            {showArchivedSection ? (
              <ChevronUp className="w-4 h-4 text-zinc-400" />
            ) : (
              <ChevronDown className="w-4 h-4 text-zinc-400" />
            )}
          </button>

          {showArchivedSection && (
            <div className="space-y-2.5">
              {filteredArchivedVariants.length === 0 ? (
                <div className="p-4 rounded-2xl bg-zinc-900/70 border border-zinc-800 text-xs text-zinc-400 text-center">
                  Nessun esercizio archiviato corrisponde ai filtri selezionati.
                </div>
              ) : (
                filteredArchivedVariants.map(variant => {
                  const stats = variantWeights[variant.id];
                  const estimated1RM = getBestEstimated1RMFromStats(stats, variant, userProfile, prsResetAt);
                  const model = buildVariantPresentation({
                    variant,
                    stats,
                    userProfile,
                    prsResetAt,
                    estimated1RM,
                    sessionLogs
                  });
                  const isExpanded = expandedVariantId === variant.id;
                  const totalStoredHistoryCount = stats?.history?.length || 0;

                  return (
                    <article
                      key={variant.id}
                      aria-label={`${variant.name} (Archiviato)`}
                      className="bg-zinc-900/75 border border-amber-500/25 rounded-2xl p-3.5 transition-colors"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <h2 className="text-sm font-semibold text-zinc-200 truncate">
                              {variant.name}
                            </h2>
                            <span className="px-1.5 py-0.5 rounded-md bg-amber-500/15 border border-amber-500/35 text-amber-300 text-[10px] font-bold shrink-0">
                              Archiviato
                            </span>
                          </div>
                          <p className="text-[11px] text-zinc-500 truncate mt-0.5">
                            <span className="capitalize text-amber-400/80">{variant.category}</span>
                            {' · '}
                            {model.subtitleText.slice(variant.category.length + 3)}
                          </p>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              setExerciseFormState({
                                isOpen: true,
                                mode: 'edit',
                                variant
                              })
                            }
                            className="min-h-[40px] px-2.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs font-medium inline-flex items-center gap-1"
                          >
                            <Sliders className="w-3.5 h-3.5" />
                            <span>Modifica esercizio</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRestoreArchived(variant)}
                            className="min-h-[40px] px-3 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300 text-xs font-bold inline-flex items-center gap-1"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>Ripristina</span>
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-3 divide-x divide-zinc-800 mt-3 pt-2.5 border-t border-zinc-800/80 text-center tabular-nums">
                        <div className="px-1">
                          <div className="text-[10px] text-amber-400/90 font-medium flex items-center justify-center gap-1">
                            <Trophy className="w-2.5 h-2.5" />
                            <span>{model.kpi1Label}</span>
                          </div>
                          <div className="text-sm font-bold font-mono text-white mt-0.5">
                            {model.kpi1Value}
                          </div>
                        </div>
                        <div className="px-1">
                          <div className="text-[10px] text-zinc-500 font-medium">{model.kpi2Label}</div>
                          <div className="text-sm font-bold font-mono text-emerald-400 mt-0.5">
                            {model.kpi2Value}
                          </div>
                        </div>
                        <div className="px-1">
                          <div className="text-[10px] text-zinc-500 font-medium">{model.kpi3Label}</div>
                          <div className="text-sm font-bold font-mono text-zinc-300 mt-0.5">
                            {model.kpi3Value}
                          </div>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => setExpandedVariantId(isExpanded ? null : variant.id)}
                        className="w-full min-h-[44px] mt-2.5 pt-2 border-t border-zinc-800/70 flex items-center justify-between text-[11px] text-zinc-500 hover:text-zinc-300 transition-colors"
                      >
                        <span className="truncate">
                          {model.isLegacyAggregateOnly
                            ? 'Dettagli & storico (legacy)'
                            : `Dettagli & storico (${totalStoredHistoryCount})`}
                        </span>
                        {isExpanded ? (
                          <ChevronUp className="w-3.5 h-3.5 shrink-0" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                        )}
                      </button>

                      {isExpanded && (
                        <div className="mt-2.5 pt-2.5 border-t border-zinc-800/60 space-y-2 text-xs text-zinc-400">
                          <p>
                            <span className="text-zinc-200 font-medium">Regola: </span>
                            {variant.progressionRule}
                          </p>
                          {model.classifiedHistory.length > 0 ? (
                            <div className="divide-y divide-zinc-800/60">
                              {model.classifiedHistory.map((item, i) => {
                                const vp = item.volumePresentation;
                                const primaryMetric = resolveExpandedHistoryPrimaryMetric(
                                  item.entry,
                                  vp.primaryMetricContext
                                );
                                return (
                                  <div key={i} className="py-1.5 flex items-center justify-between gap-2 tabular-nums">
                                    <span className="text-zinc-400 flex items-center gap-1.5">
                                      <Calendar className="w-3 h-3 text-zinc-600 shrink-0" />
                                      <span>{item.dateLabel}</span>
                                    </span>
                                    <span className="font-mono font-semibold text-zinc-200">
                                      {primaryMetric.text}
                                    </span>
                                  </div>
                                );
                              })}
                            </div>
                          ) : (
                            <div className="text-xs text-zinc-500">Nessuna prestazione registrata.</div>
                          )}
                        </div>
                      )}
                    </article>
                  );
                })
              )}
            </div>
          )}
        </section>
      )}
    </div>

      {/* Shared Custom Exercise Create / Edit Modal */}
      <ExerciseFormModal
        isOpen={exerciseFormState.isOpen}
        mode={exerciseFormState.mode}
        initialVariant={exerciseFormState.variant}
        hasRecordedHistory={
          exerciseFormState.mode === 'edit' && exerciseFormState.variant
            ? hasVariantRecordedHistory(exerciseFormState.variant)
            : undefined
        }
        existingNames={variants.map(v => v.name)}
        onClose={() => setExerciseFormState({ isOpen: false, mode: 'create' })}
        onSubmit={handleExerciseFormSubmit}
      />

      {/* Archive Custom Variant Confirmation */}
      <ConfirmDialog
        isOpen={Boolean(archiveConfirmTarget)}
        variant="warning"
        icon={<Archive className="w-5 h-5" />}
        title={`Archivia "${archiveConfirmTarget?.name || ''}"?`}
        description="L'esercizio non sarà più selezionabile per nuove schede o nuovi allenamenti, ma lo storico, i record (PR) e le schede già salvate resteranno intatti. Potrai ripristinarlo in qualsiasi momento."
        confirmLabel="Archivia"
        cancelLabel="Annulla"
        onCancel={() => setArchiveConfirmTarget(null)}
        onConfirm={handleConfirmArchive}
      />

      {/* Manual Weight Update Modal */}
      {manualLogModal && (() => {
        const modalVar = variants.find(v => v.id === manualLogModal.variantId);
        if (!modalVar) return null;
        const modalStats = variantWeights[modalVar.id];
        const modalEst1RM = getBestEstimated1RMFromStats(modalStats, modalVar, userProfile, prsResetAt);
        const modalModel = buildVariantPresentation({
          variant: modalVar,
          stats: modalStats,
          userProfile,
          prsResetAt,
          estimated1RM: modalEst1RM
        });
        const modalBio = modalModel.isBwStrength
          ? getBodyweightBiomechanics(modalVar, manualLogModal.weight, userProfile)
          : null;
        const step = modalModel.manualModalConfig.weightStep;
        const modalConstraints = getExerciseSetInputConstraints({
          variant: modalVar,
          isFondamentale: modalVar.category === 'fondamentale',
          stepOverride: step,
          secondaryMin: 1
        });
        const primaryConstraint = {
          ...modalConstraints.primary,
          allowDecimal: modalModel.manualModalConfig.allowDecimalWeight
        };

        return (
          <ModalShell
            isOpen={true}
            onClose={() => setManualLogModal(null)}
            size="sm"
            placement="center"
            ariaLabel="Aggiorna Carico & PR"
            panelClassName="bg-zinc-900 border border-zinc-800 rounded-3xl p-5 shadow-2xl modal-panel-enter"
          >
            <div className="flex items-start justify-between gap-2 mb-4">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-white mb-0.5">
                  Aggiorna Carico & PR
                </h3>
                <p className="text-xs text-zinc-400 truncate">
                  {manualLogModal.variantName}
                </p>
              </div>
              <ModalCloseButton onClick={() => setManualLogModal(null)} />
            </div>

            <form onSubmit={handleSaveManualLog} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-zinc-400 mb-1">
                  {modalModel.manualModalConfig.weightLabel}
                </label>
                {modalModel.isBwStrength && modalBio && (
                  <p className="text-[11px] text-emerald-400/90 mb-2 font-mono tabular-nums">
                    {modalModel.hasValidProfileWeight
                      ? `Stima su profilo ${userProfile.weightKg} kg (~${modalBio.bodyMassMovedKg} kg)`
                      : `Stima su peso di riferimento 75 kg (~${modalBio.bodyMassMovedKg} kg)`}{' '}
                    → Tot. effettivo {modalBio.effectiveLoadKg} kg
                  </p>
                )}
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setManualLogModal(prev =>
                        prev ? { ...prev, weight: stepNumericValue(prev.weight, -step, primaryConstraint) } : null
                      )
                    }
                    aria-label="Diminuisci valore"
                    className="min-w-[44px] min-h-[44px] w-11 h-11 rounded-xl bg-zinc-800 hover:bg-zinc-700 font-bold text-white"
                  >
                    -
                  </button>
                  <EditableNumberInput
                    min={primaryConstraint.min}
                    max={primaryConstraint.max}
                    allowDecimal={primaryConstraint.allowDecimal}
                    fallbackValue={0}
                    value={manualLogModal.weight}
                    onChange={val =>
                      setManualLogModal(prev => (prev ? { ...prev, weight: val } : null))
                    }
                    ariaLabel={modalModel.manualModalConfig.weightLabel}
                    className="flex-1 min-h-[44px] bg-zinc-800 border border-zinc-700 rounded-xl py-2 px-3 text-center text-lg font-bold font-mono text-white focus:outline-none focus:border-emerald-500"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setManualLogModal(prev =>
                        prev ? { ...prev, weight: stepNumericValue(prev.weight, +step, primaryConstraint) } : null
                      )
                    }
                    aria-label="Aumenta valore"
                    className="min-w-[44px] min-h-[44px] w-11 h-11 rounded-xl bg-zinc-800 hover:bg-zinc-700 font-bold text-white"
                  >
                    +
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-400 mb-1">
                  {modalModel.manualModalConfig.repsLabel}
                </label>
                <EditableNumberInput
                  min={modalConstraints.secondary.min}
                  max={modalConstraints.secondary.max}
                  allowDecimal={modalConstraints.secondary.allowDecimal}
                  fallbackValue={modalModel.manualModalConfig.initialReps}
                  value={manualLogModal.reps}
                  onChange={val =>
                    setManualLogModal(prev => (prev ? { ...prev, reps: val } : null))
                  }
                  ariaLabel={modalModel.manualModalConfig.repsLabel}
                  className="w-full min-h-[44px] bg-zinc-800 border border-zinc-700 rounded-xl py-2 px-3 text-center text-sm font-bold font-mono text-white focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setManualLogModal(null)}
                  className="flex-1 min-h-[44px] py-2.5 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 rounded-xl text-xs font-bold"
                >
                  Annulla
                </button>
                <button
                  type="submit"
                  className="flex-1 min-h-[44px] py-2.5 bg-emerald-500 hover:bg-emerald-400 text-zinc-950 rounded-xl text-xs font-bold"
                >
                  Salva nel Tracker
                </button>
              </div>
            </form>
          </ModalShell>
        );
      })()}

      {/* Reset All PRs In-App Confirmation Dialog */}
      <ConfirmDialog
        isOpen={showResetPRsModal}
        variant="danger"
        icon={<RotateCcw className="w-5 h-5" />}
        title="Azzera Tutti i Record (PR)?"
        description="Questa operazione azzererà tutti i massimali (PR) e i carichi correnti visualizzati, mantenendo archiviato lo storico delle sedute."
        confirmLabel="Sì, Azzera PR"
        cancelLabel="Annulla"
        onCancel={() => setShowResetPRsModal(false)}
        onConfirm={handleConfirmResetAllPRs}
      >
        <div className="p-2.5 bg-zinc-950/80 rounded-2xl border border-zinc-800 text-[11px] text-zinc-400 text-left">
          <span className="text-zinc-200 font-semibold block mb-0.5">• I nuovi allenamenti</span>
          ripartiranno senza PR correnti precompilati.
          <span className="text-zinc-200 font-semibold block mt-1">• Lo storico sedute</span>
          precedenti resta archiviato per consultazione.
        </div>
      </ConfirmDialog>
    </div>
  );
};
