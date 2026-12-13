import React, { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  Check,
  ChevronRight,
  Plus,
  Search,
  Sparkles,
  Trophy,
  X,
  Zap
} from 'lucide-react';
import {
  CardioUserProfile,
  ExerciseVariant,
  ExerciseVariantStats,
  MuscleGroup
} from '../types/workout';
import {
  groupVariantsByMuscleGroup,
  MUSCLE_GROUPS,
  ORDERED_MUSCLE_GROUPS
} from '../utils/muscleGroups';
import {
  buildVariantPresentation,
  getVariantSummaryMetrics,
  isBodyweightStrengthVariant
} from '../utils/weightTrackingPresentation';
import { DEFAULT_USER_PROFILE } from '../utils/calorieCalculator';
import {
  compareTemporalRecordsDesc,
  parseTemporalString,
  resolveHistoryEntryTemporalPoint,
  TemporalPrecision,
  TemporalSortableDescriptor
} from '../utils/temporal';
import { isVariantArchived } from '../utils/exerciseSemantics';
import { BottomSheet } from './ui/BottomSheet';
import { FilterChipOption, FilterChipsBar } from './ui/FilterChipsBar';

export interface StandaloneSetsPreset {
  sets: number;
  reps: number;
}

export type ExercisePickerMode = 'swap' | 'add_standalone' | 'pick';

export interface ExercisePickerSelectOptions {
  applyToMaster?: boolean;
  initialSetsPreset?: StandaloneSetsPreset;
}

export interface ExercisePickerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelect: (variantId: string, options?: ExercisePickerSelectOptions) => void;
  mode?: ExercisePickerMode;
  variants: ExerciseVariant[];
  variantWeights: Record<string, ExerciseVariantStats>;
  userProfile?: CardioUserProfile;
  prsResetAt?: number | null;
  currentVariantId?: string;
  pattern?: string;
  filterPredicate?: (variant: ExerciseVariant) => boolean;
  title?: string;
  subtitle?: string;
  showMasterToggle?: boolean;
  initialApplyToMaster?: boolean;
  showQuickPicks?: boolean;
  createButtonLabel?: string;
  onRequestCreateCustom?: (prefillName: string) => void;
}

type PickerMuscleFilter = MuscleGroup | 'all' | 'corpo_libero';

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

export const ExercisePickerModal: React.FC<ExercisePickerModalProps> = ({
  isOpen,
  onClose,
  onSelect,
  mode = 'pick',
  variants,
  variantWeights,
  userProfile,
  prsResetAt,
  currentVariantId = '',
  pattern = '',
  filterPredicate,
  title,
  subtitle,
  showMasterToggle = true,
  initialApplyToMaster = true,
  showQuickPicks = true,
  createButtonLabel = 'Nuovo',
  onRequestCreateCustom
}) => {
  const isStandaloneMode = mode === 'add_standalone';
  const isSwapMode = mode === 'swap';
  const resolvedUserProfile = userProfile ?? DEFAULT_USER_PROFILE;
  const resolvedPrsResetAt = prsResetAt ?? null;

  const [selectedMuscleFilter, setSelectedMuscleFilter] =
    useState<PickerMuscleFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [applyToMaster, setApplyToMaster] = useState(initialApplyToMaster);
  const [selectedSetPresetId, setSelectedSetPresetId] = useState<string>('1_live');

  useEffect(() => {
    if (!isOpen) return;
    setSelectedMuscleFilter('all');
    setSearchQuery('');
    setSelectedSetPresetId('1_live');
    setApplyToMaster(initialApplyToMaster);
  }, [isOpen, mode, initialApplyToMaster]);

  const currentVar = useMemo(
    () => (currentVariantId ? variants.find(v => v.id === currentVariantId) : undefined),
    [variants, currentVariantId]
  );

  // Pool selezionabile: esclude rigorosamente le varianti archiviate e applica filterPredicate
  const selectableVariants = useMemo(
    () =>
      variants.filter(
        v => !isVariantArchived(v) && (!filterPredicate || filterPredicate(v))
      ),
    [variants, filterPredicate]
  );

  // Quick Picks (fino a 6): solo pool selezionabile, preservando invarianti C.8.2-B2.1.1
  const quickPickVariants = useMemo(() => {
    if (!showQuickPicks) return [];

    const buildQuickPickTemporalDescriptor = (v: ExerciseVariant): TemporalSortableDescriptor => {
      const stats = variantWeights[v.id];
      const presentation = buildVariantPresentation({
        variant: v,
        stats,
        userProfile: resolvedUserProfile,
        prsResetAt: resolvedPrsResetAt,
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

    const recentIds = selectableVariants
      .map(v => ({
        variant: v,
        summary: getVariantSummaryMetrics({
          variant: v,
          stats: variantWeights[v.id],
          userProfile: resolvedUserProfile,
          prsResetAt: resolvedPrsResetAt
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
      .map(id => selectableVariants.find(v => v.id === id))
      .filter((v): v is ExerciseVariant => Boolean(v))
      .slice(0, 6);
  }, [showQuickPicks, selectableVariants, variantWeights, resolvedUserProfile, resolvedPrsResetAt]);

  const filteredVariants = useMemo(() => {
    return selectableVariants.filter(v => {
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
  }, [selectableVariants, selectedMuscleFilter, searchQuery]);

  const groupedList = useMemo(
    () => groupVariantsByMuscleGroup(filteredVariants),
    [filteredVariants]
  );

  const muscleCounts = useMemo(() => {
    const map: Record<string, number> = {};
    selectableVariants.forEach(v => {
      map[v.muscleGroup] = (map[v.muscleGroup] || 0) + 1;
    });
    return map;
  }, [selectableVariants]);

  const bodyweightCount = useMemo(
    () => selectableVariants.filter(v => isBodyweightStrengthVariant(v)).length,
    [selectableVariants]
  );

  const filterChips = useMemo<FilterChipOption<PickerMuscleFilter>[]>(() => {
    const base: FilterChipOption<PickerMuscleFilter>[] = [
      {
        id: 'all',
        label: `Tutti (${selectableVariants.length})`
      },
      {
        id: 'corpo_libero',
        label: `Corpo libero (${bodyweightCount})`
      }
    ];
    for (const mg of ORDERED_MUSCLE_GROUPS) {
      const meta = MUSCLE_GROUPS[mg];
      const count = muscleCounts[mg] || 0;
      base.push({
        id: mg,
        label: `${meta.shortLabel} (${count})`,
        title: `${meta.label} (${count})`
      });
    }
    return base;
  }, [selectableVariants.length, bodyweightCount, muscleCounts]);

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
    if (isVariantArchived(variant)) return;
    onSelect(variant.id, {
      applyToMaster: isSwapMode ? applyToMaster : false,
      initialSetsPreset: resolvePresetForVariant(variant)
    });
  };

  const handleChipChange = (nextFilter: PickerMuscleFilter) => {
    if (nextFilter !== 'all' && nextFilter === selectedMuscleFilter) {
      setSelectedMuscleFilter('all');
    } else {
      setSelectedMuscleFilter(nextFilter);
    }
  };

  const resolvedTitle =
    title ||
    (isStandaloneMode
      ? 'Scegli Esercizio Singolo'
      : 'Seleziona Esercizio');
  const resolvedSubtitle =
    subtitle ||
    (isStandaloneMode
      ? 'Esercizio Singolo (Fuori Super Serie)'
      : 'Catalogo Esercizi');

  const headerActions = onRequestCreateCustom ? (
    <button
      type="button"
      onClick={() => onRequestCreateCustom(searchQuery.trim())}
      className="px-3 min-h-[44px] rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300 text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
    >
      <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
      <span>{createButtonLabel}</span>
    </button>
  ) : undefined;

  const footerContent = isStandaloneMode ? (
    <div className="space-y-1.5">
      <div className="text-[10px] font-bold text-violet-300 uppercase tracking-wider">
        Serie iniziali all&apos;aggiunta (modificabili anche live):
      </div>
      <div className="grid grid-cols-4 gap-1.5">
        {STANDALONE_SET_PRESETS.map(p => (
          <button
            key={p.id}
            type="button"
            onClick={() => setSelectedSetPresetId(p.id)}
            className={`min-h-[38px] py-1.5 px-1 rounded-xl text-[10px] font-bold border transition-all ${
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
  ) : isSwapMode && showMasterToggle ? (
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
  ) : undefined;

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      title={resolvedTitle}
      subtitle={resolvedSubtitle}
      size="lg"
      headerActions={headerActions}
      footer={footerContent}
    >
      <div className="space-y-3.5">
        {/* Ricerca e filtri */}
        <div className="space-y-2.5">
          <div className="relative">
            <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Cerca nome, muscolo o attrezzo (es. Squat, Manubri, Dorsali)..."
              value={searchQuery}
              onFocus={e => e.currentTarget.select()}
              onChange={e => setSearchQuery(e.target.value)}
              className="w-full bg-zinc-950 border border-zinc-700/80 rounded-xl pl-9 pr-9 py-2.5 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-emerald-500"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white p-1"
                aria-label="Svuota ricerca"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <FilterChipsBar
            items={filterChips}
            value={selectedMuscleFilter}
            onChange={handleChipChange}
            ariaLabel="Filtra esercizi per gruppo muscolare"
            layout="wrap"
          />
        </div>

        {/* Contesto variante corrente se archiviata: visibile ma non riselezionabile */}
        {currentVar && isVariantArchived(currentVar) && (
          <div
            aria-disabled="true"
            className="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-between gap-2 text-xs text-amber-200"
          >
            <div className="min-w-0">
              <div className="font-bold text-amber-300 truncate">{currentVar.name}</div>
              <div className="text-[11px] text-amber-200/80">
                Questa variante è archiviata: scegli un esercizio attivo dall&apos;elenco per sostituirla.
              </div>
            </div>
            <span className="px-2 py-1 rounded-lg bg-amber-500/20 border border-amber-500/35 text-[10px] font-bold uppercase tracking-wider shrink-0 inline-flex items-center gap-1">
              <Archive className="w-3 h-3" />
              Attuale · Archiviata
            </span>
          </div>
        )}

        {/* Nota tecnica per KB swing */}
        {pattern === 'swing' && (
          <div className="p-2.5 bg-amber-500/10 border border-amber-500/30 rounded-2xl flex items-start gap-2 text-xs text-amber-200">
            <Sparkles className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <div>
              <span className="font-bold text-amber-300">Regola PDF:</span> Se la zona lombare protesta con il KB swing, scegli <span className="underline font-semibold">Goblet squat pesante</span>!
            </div>
          </div>
        )}

        {/* Quick Picks */}
        {!searchQuery.trim() && selectedMuscleFilter === 'all' && quickPickVariants.length > 0 && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] font-bold text-zinc-400 uppercase tracking-wider">
              <span className="flex items-center gap-1 text-amber-400">
                <Zap className="w-3.5 h-3.5 fill-current" />
                Scelta Rapida (Recenti &amp; Fondamentali)
              </span>
              <span className="text-[10px] text-zinc-500 font-normal">1 tocco</span>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {quickPickVariants.map(v => {
                const summary = getVariantSummaryMetrics({
                  variant: v,
                  stats: variantWeights[v.id],
                  userProfile: resolvedUserProfile,
                  prsResetAt: resolvedPrsResetAt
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
                      <div className="text-xs font-bold text-white truncate">{v.name}</div>
                      <div className="text-[10px] text-zinc-400 truncate">
                        {MUSCLE_GROUPS[v.muscleGroup]?.shortLabel} · {quickLoadText}
                      </div>
                    </div>
                    <Plus
                      className={`w-3.5 h-3.5 shrink-0 ${
                        isStandaloneMode ? 'text-violet-400' : 'text-emerald-400'
                      }`}
                    />
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Lista raggruppata per gruppo muscolare */}
        <div className="space-y-3">
          {groupedList.length === 0 ? (
            <div className="p-6 text-center space-y-3 bg-zinc-950/60 border border-zinc-800 rounded-2xl">
              {searchQuery.trim() ? (
                <p className="text-xs text-zinc-400">
                  Nessun esercizio trovato per &quot;<strong className="text-white">{searchQuery.trim()}</strong>&quot;.
                </p>
              ) : (
                <p className="text-xs text-zinc-400">
                  Nessun esercizio disponibile con i filtri selezionati.
                </p>
              )}
              {searchQuery.trim() && onRequestCreateCustom && (
                <button
                  type="button"
                  onClick={() => onRequestCreateCustom(searchQuery.trim())}
                  className="px-4 py-2.5 bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-black text-xs rounded-xl inline-flex items-center gap-1.5"
                >
                  <Plus className="w-4 h-4 stroke-[3]" />
                  <span>Crea &quot;{searchQuery.trim()}&quot; come esercizio personalizzato</span>
                </button>
              )}
            </div>
          ) : (
            groupedList.map(group => (
              <div key={group.group} className="space-y-1.5">
                <div className="sticky top-0 z-10 bg-zinc-900/95 backdrop-blur-sm py-1 flex items-center justify-between border-b border-zinc-800/70">
                  <span className="text-[11px] font-black uppercase tracking-wider text-zinc-300 flex items-center gap-1.5">
                    <span>{group.meta.icon}</span>
                    <span>{group.meta.label}</span>
                  </span>
                  <span className="text-[10px] font-mono text-zinc-500">
                    {group.variants.length}
                  </span>
                </div>

                <div className="space-y-1">
                  {group.variants.map(variant => {
                    const isSelected = variant.id === currentVariantId;
                    const summary = getVariantSummaryMetrics({
                      variant,
                      stats: variantWeights[variant.id],
                      userProfile: resolvedUserProfile,
                      prsResetAt: resolvedPrsResetAt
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
                            <ChevronRight
                              className={`w-4 h-4 ${
                                isStandaloneMode ? 'text-violet-400' : 'text-zinc-500'
                              }`}
                            />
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

        {onRequestCreateCustom && (
          <button
            type="button"
            onClick={() => onRequestCreateCustom(searchQuery.trim())}
            className="w-full mt-2 py-3 border-2 border-dashed border-zinc-700 hover:border-emerald-500/50 rounded-2xl text-xs font-bold text-zinc-300 hover:text-emerald-300 flex items-center justify-center gap-2 transition-colors"
          >
            <Plus className="w-4 h-4 text-emerald-400" />
            Crea Nuovo Esercizio Personalizzato
          </button>
        )}
      </div>
    </BottomSheet>
  );
};
