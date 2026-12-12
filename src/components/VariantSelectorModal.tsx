import React, { useState, useMemo } from 'react';
import { useWorkout } from '../context/WorkoutContext';
import { MuscleGroup, ExerciseCategory, ExerciseVariant } from '../types/workout';
import { groupVariantsByMuscleGroup, MUSCLE_GROUPS, ORDERED_MUSCLE_GROUPS } from '../utils/muscleGroups';
import {
  buildVariantPresentation,
  getVariantSummaryMetrics,
  isBodyweightStrengthVariant
} from '../utils/weightTrackingPresentation';
import {
  compareTemporalRecordsDesc,
  parseTemporalString,
  resolveHistoryEntryTemporalPoint,
  TemporalPrecision,
  TemporalSortableDescriptor
} from '../utils/temporal';
import {
  buildProgressionRuleForUnit,
  getSuggestedProgressionStepForForm,
  inferDefaultUnitForVariantForm
} from '../utils/exerciseSemantics';
import { EditableNumberInput } from './EditableNumberInput';
import {
  clampNumericValue,
  getVariantStepInputConstraints
} from '../utils/numericInputRules';
import { X, Check, Plus, Trophy, Sparkles, Search, Zap, ChevronRight } from 'lucide-react';

export interface StandaloneSetsPreset {
  sets: number;
  reps: number;
}

interface VariantSelectorModalProps {
  currentVariantId: string;
  pattern: string;
  isOpen: boolean;
  mode?: 'swap' | 'add_standalone';
  hideMasterToggle?: boolean;
  customSubtitle?: string;
  customTitle?: string;
  onClose: () => void;
  onSelect: (
    newVariantId: string,
    applyToMaster?: boolean,
    initialSetsPreset?: StandaloneSetsPreset
  ) => void;
}

const STANDALONE_SET_PRESETS: { id: string; label: string; sets: number; reps?: number }[] = [
  { id: '1_live', label: '1 Serie (Live)', sets: 1 },
  { id: '3_10', label: '3 × 10', sets: 3, reps: 10 },
  { id: '4_10', label: '4 × 10', sets: 4, reps: 10 },
  { id: '5_5', label: '5 × 5', sets: 5, reps: 5 }
];

const STAPLE_IDS = [
  'back_squat',
  'panca_piana',
  'trazioni_sbarra',
  'military_press',
  'hip_thrust',
  'curl_bilanciere',
  'french_press_manubrio',
  'alzate_laterali'
];

export const VariantSelectorModal: React.FC<VariantSelectorModalProps> = ({
  currentVariantId,
  pattern,
  isOpen,
  mode = 'swap',
  hideMasterToggle = false,
  customSubtitle,
  customTitle,
  onClose,
  onSelect
}) => {
  const { variants, variantWeights, addVariant, userProfile, prsResetAt } = useWorkout();
  const [showAddForm, setShowAddForm] = useState(false);
  const [applyToMaster, setApplyToMaster] = useState(true);
  const isStandaloneMode = mode === 'add_standalone';
  const [selectedMuscleFilter, setSelectedMuscleFilter] = useState<MuscleGroup | 'all' | 'corpo_libero'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSetPresetId, setSelectedSetPresetId] = useState<string>('1_live');

  // New variant form state
  const [newName, setNewName] = useState('');
  const [newEquipment, setNewEquipment] = useState<ExerciseVariant['equipment']>('bilanciere');
  const [newMuscle, setNewMuscle] = useState<MuscleGroup>('gambe');
  const [newCategory, setNewCategory] = useState<ExerciseCategory>('fondamentale');
  const [newDefaultUnit, setNewDefaultUnit] = useState<ExerciseVariant['defaultUnit']>('kg');
  const [unitManuallyEdited, setUnitManuallyEdited] = useState(false);
  const [newStepKg, setNewStepKg] = useState<number>(2.5);
  const [newNotes, setNewNotes] = useState('');

  const currentVar = variants.find(v => v.id === currentVariantId);

  // Recent & Staple quick picks (up to 6)
  const quickPickVariants = useMemo(() => {
    const buildQuickPickTemporalDescriptor = (v: ExerciseVariant): TemporalSortableDescriptor => {
      const stats = variantWeights[v.id];
      const presentation = buildVariantPresentation({
        variant: v,
        stats,
        userProfile,
        prsResetAt,
        estimated1RM: 0
      });

      const activeTimed = presentation.classifiedHistory
        .filter(item => item.countsTowardCurrentKpis)
        .map(item => ({
          entry: item.entry,
          tp: resolveHistoryEntryTemporalPoint(item.entry)
        }))
        .filter(
          (
            item
          ): item is {
            entry: typeof item.entry;
            tp: {
              timestampMs: number;
              precision: 'instant' | 'date-only';
              localDayOrdinal: number;
              source: typeof item.tp.source;
            };
          } =>
            item.tp.precision !== 'untimed' &&
            item.tp.timestampMs !== null &&
            item.tp.localDayOrdinal !== null
        );

      if (activeTimed.length > 0) {
        const maxDay = Math.max(...activeTimed.map(item => item.tp.localDayOrdinal));
        const sameDayItems = activeTimed.filter(item => item.tp.localDayOrdinal === maxDay);
        const dateOnlyPoint = sameDayItems.find(item => item.tp.precision === 'date-only');

        // Date-only and instant on the same day have no provable intra-day order: keep day-level precision without fabricating an instant.
        if (dateOnlyPoint) {
          return {
            timestampMs: dateOnlyPoint.tp.timestampMs,
            precision: 'date-only',
            localDayOrdinal: maxDay,
            sourceKind: 'legacy',
            secondaryIdentityKey: v.id,
            rawDate: dateOnlyPoint.entry.date || ''
          };
        }

        let latestInstant = sameDayItems[0];
        for (const candidate of sameDayItems) {
          if (candidate.tp.timestampMs > latestInstant.tp.timestampMs) {
            latestInstant = candidate;
          }
        }
        return {
          timestampMs: latestInstant.tp.timestampMs,
          precision: 'instant',
          localDayOrdinal: maxDay,
          sourceKind: 'legacy',
          secondaryIdentityKey: v.id,
          rawDate: latestInstant.entry.date || ''
        };
      }

      if (presentation.isLegacyAggregateOnly && stats?.lastTrainedDate) {
        const legacyTp = parseTemporalString(stats.lastTrainedDate);
        if (legacyTp.precision !== 'untimed' && legacyTp.timestampMs !== null) {
          return {
            timestampMs: legacyTp.timestampMs,
            precision: legacyTp.precision,
            localDayOrdinal: legacyTp.localDayOrdinal,
            sourceKind: 'legacy',
            secondaryIdentityKey: v.id,
            rawDate: stats.lastTrainedDate
          };
        }
      }

      return {
        timestampMs: null,
        precision: 'untimed' as TemporalPrecision,
        localDayOrdinal: null,
        sourceKind: 'legacy',
        secondaryIdentityKey: v.id,
        rawDate: ''
      };
    };

    const recentIds = variants
      .map(v => ({
        variant: v,
        summary: getVariantSummaryMetrics({
          variant: v,
          stats: variantWeights[v.id],
          userProfile,
          prsResetAt
        })
      }))
      .filter(item => item.summary.hasUsablePerformance)
      .map(item => ({
        ...item,
        descriptor: buildQuickPickTemporalDescriptor(item.variant)
      }))
      .sort((a, b) => compareTemporalRecordsDesc(a.descriptor, b.descriptor))
      .map(item => item.variant.id);

    const combinedIds = Array.from(new Set([...recentIds, ...STAPLE_IDS]));
    return combinedIds
      .map(id => variants.find(v => v.id === id))
      .filter((v): v is NonNullable<typeof v> => Boolean(v))
      .slice(0, 6);
  }, [variants, variantWeights, userProfile, prsResetAt]);

  // Filtered variants
  const filteredVariants = useMemo(() => {
    return variants.filter(v => {
      if (selectedMuscleFilter === 'corpo_libero') {
        if (!isBodyweightStrengthVariant(v)) return false;
      } else if (selectedMuscleFilter !== 'all' && v.muscleGroup !== selectedMuscleFilter) {
        return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matchesName = v.name.toLowerCase().includes(q);
        const matchesEquip = v.equipment.toLowerCase().includes(q);
        const matchesMuscle = MUSCLE_GROUPS[v.muscleGroup]?.label.toLowerCase().includes(q);
        return matchesName || matchesEquip || matchesMuscle;
      }
      return true;
    });
  }, [variants, selectedMuscleFilter, searchQuery]);

  // Grouped and ordered by canonical muscle group
  const groupedList = useMemo(() => {
    return groupVariantsByMuscleGroup(filteredVariants);
  }, [filteredVariants]);

  // Counts per muscle group & bodyweight
  const muscleCounts = useMemo(() => {
    const map: Record<string, number> = {};
    variants.forEach(v => {
      map[v.muscleGroup] = (map[v.muscleGroup] || 0) + 1;
    });
    return map;
  }, [variants]);

  const bodyweightCount = useMemo(
    () => variants.filter(v => isBodyweightStrengthVariant(v)).length,
    [variants]
  );

  if (!isOpen) return null;

  const resolvePresetForVariant = (variant: ExerciseVariant): StandaloneSetsPreset | undefined => {
    if (!isStandaloneMode) return undefined;
    const preset = STANDALONE_SET_PRESETS.find(p => p.id === selectedSetPresetId);
    if (!preset) return undefined;
    const defaultReps =
      variant.defaultUnit === 'secondi'
        ? 45
        : variant.category === 'cardio' ||
          variant.defaultUnit === 'metri' ||
          variant.defaultUnit === 'calorie' ||
          variant.defaultUnit === 'ripetizioni'
        ? 1
        : variant.category === 'fondamentale'
        ? 5
        : 10;
    return {
      sets: preset.sets,
      reps: preset.reps ?? defaultReps
    };
  };

  const handleSelectVariant = (variant: ExerciseVariant) => {
    onSelect(
      variant.id,
      isStandaloneMode ? false : applyToMaster,
      resolvePresetForVariant(variant)
    );
  };

  const syncInferredUnitAndStep = (
    name: string,
    equipment: ExerciseVariant['equipment'],
    category: ExerciseCategory,
    overrideUnit?: ExerciseVariant['defaultUnit']
  ) => {
    const unitToUse =
      overrideUnit ??
      inferDefaultUnitForVariantForm({
        equipment,
        category,
        name
      });
    setNewDefaultUnit(unitToUse);
    setNewStepKg(
      getSuggestedProgressionStepForForm({
        equipment,
        category,
        defaultUnit: unitToUse,
        name
      })
    );
  };

  const handleOpenCreateForm = (prefillName = '') => {
    let targetCategory: ExerciseCategory = currentVar ? currentVar.category : 'fondamentale';
    let targetEquipment: ExerciseVariant['equipment'] = 'bilanciere';

    if (currentVar) {
      setNewMuscle(currentVar.muscleGroup);
      setNewCategory(currentVar.category);
      targetEquipment = currentVar.equipment;
    } else if (selectedMuscleFilter === 'corpo_libero') {
      targetEquipment = 'corpo libero';
    } else if (selectedMuscleFilter !== 'all') {
      setNewMuscle(selectedMuscleFilter);
    }

    setNewEquipment(targetEquipment);
    setNewCategory(targetCategory);
    setUnitManuallyEdited(false);
    if (prefillName) {
      setNewName(prefillName);
    }
    syncInferredUnitAndStep(prefillName || newName, targetEquipment, targetCategory);
    setShowAddForm(true);
  };

  const stepConstraints = getVariantStepInputConstraints(newDefaultUnit, false);
  const stepFallbackValue = getSuggestedProgressionStepForForm({
    equipment: newEquipment,
    category: newCategory,
    defaultUnit: newDefaultUnit,
    name: newName
  });

  const handleCreateNew = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;

    const clampedStep = clampNumericValue(newStepKg, stepConstraints);

    const created = addVariant({
      name: newName.trim(),
      parentPattern: pattern || 'custom',
      category: newCategory,
      muscleGroup: newMuscle,
      equipment: newEquipment,
      defaultUnit: newDefaultUnit,
      progressionRule: buildProgressionRuleForUnit({
        defaultUnit: newDefaultUnit,
        stepValue: clampedStep,
        equipment: newEquipment
      }),
      suggestedStepKg: clampedStep,
      isDefaultInPdf: false,
      notes: newNotes.trim()
    });

    onSelect(
      created.id,
      isStandaloneMode ? false : applyToMaster,
      resolvePresetForVariant(created)
    );
    setShowAddForm(false);
    setNewName('');
    setNewNotes('');
    setUnitManuallyEdited(false);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="bg-zinc-900 border-t sm:border border-zinc-800 rounded-t-3xl sm:rounded-3xl w-full max-w-lg max-h-[92vh] flex flex-col overflow-hidden shadow-2xl animate-in slide-in-from-bottom duration-200">
        {/* Sticky Header */}
        <div className="p-3.5 sm:p-4 border-b border-zinc-800/80 flex items-center justify-between shrink-0 bg-zinc-900">
          <div className="min-w-0 pr-2">
            <div className={`text-[10px] uppercase tracking-wider font-black ${isStandaloneMode ? 'text-violet-400' : 'text-emerald-400'}`}>
              {customSubtitle || (isStandaloneMode ? 'Esercizio Singolo (Fuori Super Serie)' : 'Catalogo Esercizi')}
            </div>
            <h2 className="text-base font-bold text-white truncate">
              {customTitle || (isStandaloneMode ? 'Scegli Esercizio Singolo' : 'Seleziona Esercizio')}
            </h2>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {!showAddForm && (
              <button
                type="button"
                onClick={() => handleOpenCreateForm(searchQuery.trim())}
                className="px-2.5 min-h-[38px] rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300 text-[11px] font-bold flex items-center gap-1 transition-colors"
              >
                <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                <span>Nuovo</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="min-w-[40px] min-h-[40px] p-2 text-zinc-400 hover:text-white rounded-full bg-zinc-800 flex items-center justify-center"
              aria-label="Chiudi"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Sticky Search & Full Muscle Grid (when browsing list) */}
        {!showAddForm && (
          <div className="p-3 bg-zinc-950/70 border-b border-zinc-800/80 space-y-2.5 shrink-0">
            {/* Search Input */}
            <div className="relative">
              <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Cerca nome, muscolo o attrezzo (es. Squat, Manubri, Dorsali)..."
                value={searchQuery}
                onFocus={e => e.currentTarget.select()}
                onChange={e => setSearchQuery(e.target.value)}
                className="w-full bg-zinc-900 border border-zinc-700/80 rounded-xl pl-9 pr-8 py-2.5 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-emerald-500"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white p-1"
                  aria-label="Svuota ricerca"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Primary scope row: Tutti + Corpo libero */}
            <div className="grid grid-cols-2 gap-1">
              <button
                type="button"
                onClick={() => setSelectedMuscleFilter('all')}
                className={`py-1.5 px-2 rounded-xl text-[10px] font-bold border text-center transition-all truncate ${
                  selectedMuscleFilter === 'all'
                    ? isStandaloneMode
                      ? 'bg-violet-500 text-zinc-950 border-violet-400'
                      : 'bg-emerald-500 text-zinc-950 border-emerald-400'
                    : 'bg-zinc-900 text-zinc-300 border-zinc-800 hover:bg-zinc-800'
                }`}
              >
                Tutti ({variants.length})
              </button>
              <button
                type="button"
                onClick={() =>
                  setSelectedMuscleFilter(selectedMuscleFilter === 'corpo_libero' ? 'all' : 'corpo_libero')
                }
                className={`py-1.5 px-2 rounded-xl text-[10px] font-bold border text-center transition-all truncate ${
                  selectedMuscleFilter === 'corpo_libero'
                    ? isStandaloneMode
                      ? 'bg-violet-500 text-zinc-950 border-violet-400'
                      : 'bg-emerald-500 text-zinc-950 border-emerald-400'
                    : 'bg-zinc-900 text-zinc-300 border-zinc-800 hover:bg-zinc-800'
                }`}
              >
                Corpo libero ({bodyweightCount})
              </button>
            </div>

            {/* Compact All-Visible Muscle Filter Grid */}
            <div className="grid grid-cols-3 sm:grid-cols-5 gap-1">
              {ORDERED_MUSCLE_GROUPS.map(mg => {
                const meta = MUSCLE_GROUPS[mg];
                const isSelected = selectedMuscleFilter === mg;
                const count = muscleCounts[mg] || 0;
                return (
                  <button
                    key={mg}
                    type="button"
                    onClick={() => setSelectedMuscleFilter(isSelected ? 'all' : mg)}
                    className={`py-1.5 px-1 rounded-xl text-[10px] font-bold border text-center transition-all truncate ${
                      isSelected
                        ? isStandaloneMode
                          ? 'bg-violet-500 text-zinc-950 border-violet-400'
                          : 'bg-emerald-500 text-zinc-950 border-emerald-400'
                        : 'bg-zinc-900 text-zinc-300 border-zinc-800 hover:bg-zinc-800'
                    }`}
                    title={`${meta.label} (${count})`}
                  >
                    {meta.shortLabel}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-3">
          {!showAddForm ? (
            <>
              {/* Special recommendation for KB swing -> Goblet squat */}
              {pattern === 'swing' && (
                <div className="p-2.5 bg-amber-500/10 border border-amber-500/30 rounded-2xl flex items-start gap-2 text-xs text-amber-200">
                  <Sparkles className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-bold text-amber-300">Regola PDF:</span> Se la zona lombare protesta con il KB swing, scegli <span className="underline font-semibold">Goblet squat pesante</span>!
                  </div>
                </div>
              )}

              {/* Quick Picks: Recent & Staple Exercises (when not actively filtering) */}
              {!searchQuery.trim() && selectedMuscleFilter === 'all' && quickPickVariants.length > 0 && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] font-bold text-zinc-400 uppercase tracking-wider">
                    <span className="flex items-center gap-1 text-amber-400">
                      <Zap className="w-3.5 h-3.5 fill-current" />
                      Scelta Rapida (Recenti & Fondamentali)
                    </span>
                    <span className="text-[10px] text-zinc-500 font-normal">1 tocco</span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {quickPickVariants.map(v => {
                      const summary = getVariantSummaryMetrics({
                        variant: v,
                        stats: variantWeights[v.id],
                        userProfile,
                        prsResetAt
                      });
                      const quickLoadText = summary.hasUsablePerformance
                        ? summary.lastRecencyStatus === 'ambiguous'
                          ? summary.lastBadgeText ||
                            (summary.lastTrainedDateLabel === 'Data non disponibile'
                              ? 'Non determinabile'
                              : 'Pari data')
                          : summary.isNonPonderableReps
                          ? summary.lastReps !== null
                            ? summary.isMedBallReps &&
                              summary.lastWeightKg !== null &&
                              summary.lastWeightKg > 0
                              ? `${summary.lastReps} rip (${summary.lastWeightKg} kg)`
                              : `${summary.lastReps} rip`
                            : v.equipment
                          : summary.isBwStrength && summary.lastWeightKg !== null
                          ? summary.lastWeightKg > 0
                            ? `+${summary.lastWeightKg} kg zav.`
                            : '0 kg zavorra'
                          : summary.lastWeightKg !== null
                          ? `${summary.lastWeightKg} ${summary.displayExternalUnit}`
                          : summary.lastReps !== null
                          ? `${summary.lastReps} ${summary.isIsometric ? 's' : 'rip'}`
                          : v.equipment
                        : v.equipment;
                      return (
                        <button
                          key={`qp_${v.id}`}
                          type="button"
                          onClick={() => handleSelectVariant(v)}
                          className={`p-2.5 rounded-2xl border text-left transition-all active:scale-98 flex items-center justify-between gap-1.5 min-h-[48px] ${
                            isStandaloneMode
                              ? 'bg-violet-500/10 border-violet-500/30 hover:bg-violet-500/20'
                              : 'bg-zinc-800/70 border-zinc-700/70 hover:bg-zinc-800'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-white truncate">
                              {v.name}
                            </div>
                            <div className="text-[10px] text-zinc-400 truncate">
                              {MUSCLE_GROUPS[v.muscleGroup]?.shortLabel} · {quickLoadText}
                            </div>
                          </div>
                          <Plus className={`w-3.5 h-3.5 shrink-0 ${isStandaloneMode ? 'text-violet-400' : 'text-emerald-400'}`} />
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Grouped Exercise List */}
              <div className="space-y-3">
                {groupedList.length === 0 ? (
                  <div className="p-6 text-center space-y-3 bg-zinc-950/60 border border-zinc-800 rounded-2xl">
                    <p className="text-xs text-zinc-400">
                      Nessun esercizio trovato per "<strong className="text-white">{searchQuery}</strong>".
                    </p>
                    {searchQuery.trim() && (
                      <button
                        type="button"
                        onClick={() => handleOpenCreateForm(searchQuery.trim())}
                        className="px-4 py-2.5 bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-black text-xs rounded-xl inline-flex items-center gap-1.5"
                      >
                        <Plus className="w-4 h-4 stroke-[3]" />
                        <span>Crea "{searchQuery.trim()}"</span>
                      </button>
                    )}
                  </div>
                ) : (
                  groupedList.map(group => (
                    <div key={group.group} className="space-y-1.5">
                      {/* Muscle Group Section Header */}
                      <div className="sticky top-0 z-10 bg-zinc-900/95 backdrop-blur-sm py-1 flex items-center justify-between border-b border-zinc-800/70">
                        <span className="text-[11px] font-black uppercase tracking-wider text-zinc-300 flex items-center gap-1.5">
                          <span>{group.meta.icon}</span>
                          <span>{group.meta.label}</span>
                        </span>
                        <span className="text-[10px] font-mono text-zinc-500">
                          {group.variants.length}
                        </span>
                      </div>

                      {/* Compact 1-Tap Rows */}
                      <div className="space-y-1">
                        {group.variants.map(variant => {
                          const isSelected = variant.id === currentVariantId;
                          const summary = getVariantSummaryMetrics({
                            variant,
                            stats: variantWeights[variant.id],
                            userProfile,
                            prsResetAt
                          });

                          return (
                            <button
                              key={variant.id}
                              type="button"
                              onClick={() => handleSelectVariant(variant)}
                              className={`w-full text-left px-3 py-2.5 rounded-2xl border transition-all flex items-center justify-between gap-2 min-h-[50px] active:scale-[0.99] ${
                                isSelected
                                  ? 'bg-emerald-500/12 border-emerald-500/60 ring-1 ring-emerald-500/40'
                                  : 'bg-zinc-800/50 border-zinc-800 hover:bg-zinc-800 hover:border-zinc-700'
                              }`}
                            >
                              <div className="flex-1 min-w-0">
                                <div className="font-bold text-xs sm:text-sm text-white truncate">
                                  {variant.name}
                                </div>
                                <div className="text-[11px] text-zinc-400 flex items-center gap-1.5 flex-wrap">
                                  <span className="capitalize">{variant.equipment}</span>
                                  {summary.isBwStrength &&
                                    summary.bodyMassMovedKg !== null &&
                                    summary.bodyMassRatioPct !== null && (
                                      <>
                                        <span className="text-zinc-600">·</span>
                                        <span className="text-sky-300 font-mono">
                                          ~{summary.bodyMassMovedKg}kg ({summary.bodyMassRatioPct}%)
                                        </span>
                                      </>
                                    )}
                                  {summary.hasUsablePerformance && summary.lastBadgeText && (
                                    <>
                                      <span className="text-zinc-600">·</span>
                                      <span className="text-zinc-300 font-mono">
                                        {summary.lastBadgeText}
                                      </span>
                                    </>
                                  )}
                                  {summary.hasUsablePerformance && summary.prBadgeText && (
                                    <>
                                      <span className="text-zinc-600">·</span>
                                      <span className="text-amber-400 font-semibold font-mono inline-flex items-center gap-0.5">
                                        <Trophy className="w-2.5 h-2.5" />
                                        {summary.prBadgeText}
                                      </span>
                                    </>
                                  )}
                                </div>
                              </div>

                              <div className="shrink-0">
                                {isSelected ? (
                                  <div className="w-7 h-7 rounded-full bg-emerald-500 text-zinc-950 flex items-center justify-center font-bold">
                                    <Check className="w-4 h-4 stroke-[3]" />
                                  </div>
                                ) : (
                                  <ChevronRight className={`w-4 h-4 ${isStandaloneMode ? 'text-violet-400' : 'text-zinc-500'}`} />
                                )}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))
                )}
              </div>

              {/* Create new custom variant trigger */}
              <button
                type="button"
                onClick={() => handleOpenCreateForm()}
                className="w-full mt-2 py-3 border-2 border-dashed border-zinc-700 hover:border-emerald-500/50 rounded-2xl text-xs font-bold text-zinc-300 hover:text-emerald-300 flex items-center justify-center gap-2 transition-colors"
              >
                <Plus className="w-4 h-4 text-emerald-400" />
                Crea Nuovo Esercizio Personalizzato
              </button>
            </>
          ) : (
            <form onSubmit={handleCreateNew} className="space-y-4">
              <div className="flex items-center justify-between pb-2 border-b border-zinc-800">
                <span className="text-xs font-bold text-zinc-300 uppercase tracking-wider">
                  Nuovo Esercizio Personalizzato
                </span>
                <button
                  type="button"
                  onClick={() => setShowAddForm(false)}
                  className="text-xs text-zinc-400 hover:text-white"
                >
                  Torna all'elenco
                </button>
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-400 mb-1">
                  Nome Esercizio
                </label>
                <input
                  type="text"
                  required
                  placeholder="Es. Hack squat con bilanciere"
                  value={newName}
                  onFocus={e => e.currentTarget.select()}
                  onChange={e => {
                    const nextName = e.target.value;
                    setNewName(nextName);
                    if (!unitManuallyEdited) {
                      syncInferredUnitAndStep(nextName, newEquipment, newCategory);
                    }
                  }}
                  className="w-full bg-zinc-800 border border-zinc-700 rounded-xl px-3 py-2.5 text-sm text-white focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-zinc-400 mb-1">
                    Gruppo Muscolare
                  </label>
                  <select
                    value={newMuscle}
                    onChange={e => setNewMuscle(e.target.value as MuscleGroup)}
                    className="w-full bg-zinc-800 border border-zinc-700 rounded-xl px-3 py-2.5 text-xs text-white focus:outline-none focus:border-emerald-500"
                  >
                    {ORDERED_MUSCLE_GROUPS.map(mg => (
                      <option key={mg} value={mg}>
                        {MUSCLE_GROUPS[mg].icon} {MUSCLE_GROUPS[mg].label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-zinc-400 mb-1">
                    Attrezzatura
                  </label>
                  <select
                    value={newEquipment}
                    onChange={e => {
                      const nextEq = e.target.value as ExerciseVariant['equipment'];
                      setNewEquipment(nextEq);
                      if (!unitManuallyEdited) {
                        syncInferredUnitAndStep(newName, nextEq, newCategory);
                      }
                    }}
                    className="w-full bg-zinc-800 border border-zinc-700 rounded-xl px-3 py-2.5 text-xs text-white focus:outline-none focus:border-emerald-500"
                  >
                    <option value="bilanciere">Bilanciere</option>
                    <option value="manubri">Manubri</option>
                    <option value="kettlebell">Kettlebell</option>
                    <option value="sbarra">Sbarra</option>
                    <option value="corpo libero">Corpo libero</option>
                    <option value="cavi">Cavi / Lat Machine</option>
                    <option value="panca">Panca</option>
                    <option value="vogatore">Vogatore</option>
                    <option value="air_bike">Air Bike</option>
                    <option value="skierg">SkiErg</option>
                    <option value="tapis_roulant">Tapis roulant</option>
                    <option value="med_ball">Med Ball</option>
                    <option value="box_plyo">Box plyo</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-zinc-400 mb-1">
                    Categoria
                  </label>
                  <select
                    value={newCategory}
                    onChange={e => {
                      const nextCat = e.target.value as ExerciseCategory;
                      setNewCategory(nextCat);
                      if (!unitManuallyEdited) {
                        syncInferredUnitAndStep(newName, newEquipment, nextCat);
                      }
                    }}
                    className="w-full bg-zinc-800 border border-zinc-700 rounded-xl px-3 py-2.5 text-xs text-white focus:outline-none focus:border-emerald-500"
                  >
                    <option value="fondamentale">Fondamentale</option>
                    <option value="metabolico">Metabolico</option>
                    <option value="accessorio">Accessorio</option>
                    <option value="braccia">Braccia</option>
                    <option value="core">Core</option>
                    <option value="funzionale">Funzionale</option>
                    <option value="cardio">Cardio</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-zinc-400 mb-1">
                    Unità di misura
                  </label>
                  <select
                    value={newDefaultUnit}
                    onChange={e => {
                      const nextUnit = e.target.value as ExerciseVariant['defaultUnit'];
                      setUnitManuallyEdited(true);
                      syncInferredUnitAndStep(newName, newEquipment, newCategory, nextUnit);
                    }}
                    className="w-full bg-zinc-800 border border-zinc-700 rounded-xl px-3 py-2.5 text-xs text-white focus:outline-none focus:border-emerald-500"
                  >
                    <option value="kg">Chilogrammi totali (kg)</option>
                    <option value="kg_lato">Carico per lato (kg/lato)</option>
                    <option value="ripetizioni">Ripetizioni / Corpo libero</option>
                    <option value="secondi">Durata isometrica (sec)</option>
                    <option value="metri">Distanza (metri)</option>
                    <option value="calorie">Calorie (cal)</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-400 mb-1">
                  {newDefaultUnit === 'metri'
                    ? 'Step incremento (+ m)'
                    : newDefaultUnit === 'calorie'
                    ? 'Step incremento (+ cal)'
                    : newDefaultUnit === 'secondi'
                    ? 'Step incremento (+ sec)'
                    : newDefaultUnit === 'ripetizioni'
                    ? 'Step incremento (+ rip)'
                    : newDefaultUnit === 'kg_lato'
                    ? 'Step incremento (+ kg/lato)'
                    : 'Step incremento (+ kg)'}
                </label>
                <EditableNumberInput
                  min={stepConstraints.min}
                  max={stepConstraints.max}
                  allowDecimal={stepConstraints.allowDecimal}
                  fallbackValue={stepFallbackValue}
                  value={newStepKg}
                  onChange={val => setNewStepKg(val)}
                  ariaLabel="Step incremento"
                  className="w-full bg-zinc-800 border border-zinc-700 rounded-xl px-3 py-2.5 text-xs font-mono font-bold text-white focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-400 mb-1">
                  Note di esecuzione (opzionale)
                </label>
                <textarea
                  rows={2}
                  placeholder="Indicazioni tecniche, postura o RPE..."
                  value={newNotes}
                  onChange={e => setNewNotes(e.target.value)}
                  className="w-full bg-zinc-800 border border-zinc-700 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-500 resize-none"
                />
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddForm(false)}
                  className="flex-1 py-2.5 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 rounded-xl text-xs font-bold"
                >
                  Annulla
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 bg-emerald-500 hover:bg-emerald-400 text-zinc-950 rounded-xl text-xs font-bold"
                >
                  {isStandaloneMode ? 'Crea e Aggiungi' : 'Salva e Applica'}
                </button>
              </div>
            </form>
          )}
        </div>

        {/* Footer: Preset Serie (when add_standalone) OR Master Update Toggle (when swap) */}
        {!showAddForm && isStandaloneMode && (
          <div className="p-3 bg-zinc-950/90 border-t border-zinc-800 shrink-0 space-y-1.5">
            <div className="text-[10px] font-bold text-violet-300 uppercase tracking-wider">
              Serie iniziali all'aggiunta (modificabili anche live):
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {STANDALONE_SET_PRESETS.map(p => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setSelectedSetPresetId(p.id)}
                  className={`py-1.5 px-1 rounded-xl text-[10px] font-bold border transition-all ${
                    selectedSetPresetId === p.id
                      ? 'bg-violet-500 text-zinc-950 border-violet-400'
                      : 'bg-zinc-900 text-zinc-300 border-zinc-800 hover:bg-zinc-800'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {!showAddForm && !isStandaloneMode && !hideMasterToggle && (
          <div className="p-3 sm:p-4 bg-zinc-950/70 border-t border-zinc-800/80 shrink-0">
            <label className="flex items-center gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={applyToMaster}
                onChange={e => setApplyToMaster(e.target.checked)}
                className="w-4 h-4 rounded text-emerald-500 focus:ring-emerald-400 bg-zinc-800 border-zinc-700"
              />
              <span className="text-xs text-zinc-300">
                Aggiorna anche la scheda master per i prossimi allenamenti
              </span>
            </label>
          </div>
        )}
      </div>
    </div>
  );
};
