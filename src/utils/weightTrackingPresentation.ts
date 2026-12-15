import {
  CardioUserProfile,
  ExerciseVariant,
  ExerciseVariantStats,
  VariantWeightHistoryEntry,
  WorkoutSessionLog
} from '../types/workout';
import { BodyweightBiomechanics, getBodyweightBiomechanics } from './bodyweight';
import {
  classifyExerciseSemantics,
  ExerciseMetricKind,
  getSemanticUnitLabel
} from './exerciseSemantics';
import {
  HistoryVolumePresentation,
  PrimaryMetricSemanticContext,
  resolveHistoryEntryVolumePresentation
} from './volumePresentation';
import {
  compareTemporalRecordsDesc,
  formatLocalDateNumeric,
  getHistoryEntryTimestampMs,
  parseValidTimestampMs,
  resolveHistoryEntryTemporalPoint,
  resolveLatestTemporalCandidate,
  TemporalRecencyStatus,
  TemporalSortableDescriptor,
  TemporalSourceKind
} from './temporal';
import { toNonNegativeFiniteOrNull } from './weightStats';

export type VariantPerformanceState =
  | 'no_performance'
  | 'preserved_only'
  | 'recorded_no_1rm'
  | 'recorded_with_1rm';

export type HistoryEntryClassification =
  | 'active'
  | 'legacy_untimed_active'
  | 'pre_reset_excluded'
  | 'legacy_untimed_excluded'
  | 'incomplete_excluded';

export interface ClassifiedHistoryEntry {
  entry: VariantWeightHistoryEntry;
  classification: HistoryEntryClassification;
  countsTowardCurrentKpis: boolean;
  dateLabel: string;
  noteLabel: string | null;
  volumePresentation: HistoryVolumePresentation;
}

export interface VariantPresentationModel {
  state: VariantPerformanceState;
  metricKind: ExerciseMetricKind;
  isCardio: boolean;
  isIsometric: boolean;
  isBwStrength: boolean;
  is1RmEligible: boolean;
  isMedBallReps: boolean;
  isNonPonderableReps: boolean;
  unitLabel: string;
  hasUsablePerformance: boolean;
  hasValidProfileWeight: boolean;
  effectiveReferenceBodyweightKg: number;
  subtitleText: string;
  subtitleCategory: string;
  subtitleDetails: string;
  kpi1Label: string;
  kpi1Value: string;
  kpi1SubLabel: string | null;
  kpi2Label: string;
  kpi2Value: string;
  kpi2SubLabel: string | null;
  kpi3Label: string;
  kpi3Value: string;
  statusMessage: string | null;
  lastPerformanceLine: string | null;
  prWeightKg: number | null;
  prReps: number | null;
  lastWeightKg: number | null;
  lastReps: number | null;
  lastTrainedDateLabel: string | null;
  lastRecencyStatus?: TemporalRecencyStatus;
  activeHistoryCount: number;
  preservedHistoryCount: number;
  isLegacyAggregateOnly: boolean;
  classifiedHistory: ClassifiedHistoryEntry[];
  manualModalConfig: {
    weightLabel: string;
    repsLabel: string;
    initialWeight: number;
    initialReps: number;
    weightStep: number;
    allowDecimalWeight: boolean;
    bwReferenceKg: number | null;
    bwMovedKg: number | null;
  };
}

export function isCardioWeightVariant(variant: Partial<ExerciseVariant>): boolean {
  return classifyExerciseSemantics(variant).isCardio;
}

export function isBodyweightStrengthVariant(variant: Partial<ExerciseVariant>): boolean {
  return classifyExerciseSemantics(variant).isDynamicBodyweightStrength;
}

export function getVariantUnitLabel(defaultUnit: ExerciseVariant['defaultUnit']): string {
  return getSemanticUnitLabel(defaultUnit);
}

export function formatHistoryDateLabel(rawDate?: string | null, timestampMs?: number): string {
  const canonicalTs = getHistoryEntryTimestampMs({
    timestampMs,
    date: typeof rawDate === 'string' ? rawDate : ''
  });
  return formatLocalDateNumeric(canonicalTs);
}

export function formatHistorySourceLabel(
  source: VariantWeightHistoryEntry['source'] | unknown
): 'Seduta' | 'Manuale' | 'Legacy' | null {
  if (source === 'session') return 'Seduta';
  if (source === 'manual') return 'Manuale';
  if (source === 'legacy') return 'Legacy';
  return null;
}

export function hasConsultableVariantRecord(
  model: Pick<
    VariantPresentationModel,
    'hasUsablePerformance' | 'preservedHistoryCount' | 'classifiedHistory'
  >
): boolean {
  if (model.hasUsablePerformance) {
    return true;
  }
  if (model.preservedHistoryCount <= 0) {
    return false;
  }
  return model.classifiedHistory.some(item => {
    if (
      item.classification !== 'pre_reset_excluded' &&
      item.classification !== 'legacy_untimed_excluded'
    ) {
      return false;
    }
    if (hasValidCompletedSets(item.entry)) {
      return true;
    }
    const primary = resolveExpandedHistoryPrimaryMetric(
      item.entry,
      item.volumePresentation.primaryMetricContext
    );
    return primary.hasRecoverableRawValue || item.volumePresentation.verifiedVolumeKg !== null;
  });
}

function getCompletedSetValidWeights(entry: VariantWeightHistoryEntry): number[] {
  return (entry.sets || [])
    .filter(s => s.completed === true)
    .map(s => toNonNegativeFiniteOrNull(s.weight))
    .filter((w): w is number => w !== null);
}

function getCompletedSetValidReps(entry: VariantWeightHistoryEntry): number[] {
  return (entry.sets || [])
    .filter(s => s.completed === true)
    .map(s => toNonNegativeFiniteOrNull(s.reps))
    .filter((r): r is number => r !== null);
}

function hasValidCompletedSets(entry: VariantWeightHistoryEntry): boolean {
  return (entry.sets || []).some(
    s =>
      s.completed === true &&
      (toNonNegativeFiniteOrNull(s.weight) !== null ||
        toNonNegativeFiniteOrNull(s.reps) !== null)
  );
}

function hasUsableLegacyAggregateWithoutHistory(
  stats: ExerciseVariantStats | undefined,
  prsResetAt: number | null
): boolean {
  if (!stats) return false;
  if ((stats.history?.length ?? 0) > 0) return false;
  if (prsResetAt !== null) return false;
  if (!stats.lastTrainedDate || stats.lastTrainedDate.trim().length === 0) return false;
  const maxW = toNonNegativeFiniteOrNull(stats.maxWeightKg);
  const lastW = toNonNegativeFiniteOrNull(stats.lastUsedWeightKg);
  const lastR = toNonNegativeFiniteOrNull(stats.lastUsedReps);
  return (
    (maxW !== null && maxW > 0) ||
    (lastW !== null && lastW > 0) ||
    (lastR !== null && lastR > 0)
  );
}

export interface VariantSummaryMetrics {
  state: VariantPerformanceState;
  metricKind: ExerciseMetricKind;
  isCardio: boolean;
  isIsometric: boolean;
  isBwStrength: boolean;
  is1RmEligible: boolean;
  isMedBallReps: boolean;
  isNonPonderableReps: boolean;
  unitLabel: string;
  displayExternalUnit: string;
  hasUsablePerformance: boolean;
  prWeightKg: number | null;
  prReps: number | null;
  lastWeightKg: number | null;
  lastReps: number | null;
  lastTrainedTimestampMs: number | null;
  lastTrainedDateLabel: string | null;
  lastRecencyStatus?: TemporalRecencyStatus;
  lastBadgeText: string | null;
  bodyMassMovedKg: number | null;
  bodyMassRatioPct: number | null;
  prValueText: string | null;
  prBadgeText: string | null;
}

interface ResolvedVariantCoreMetrics {
  state: VariantPerformanceState;
  metricKind: ExerciseMetricKind;
  isCardio: boolean;
  isIsometric: boolean;
  isBwStrength: boolean;
  is1RmEligible: boolean;
  isMedBallReps: boolean;
  isNonPonderableReps: boolean;
  unitLabel: string;
  displayExternalUnit: string;
  hasValidProfileWeight: boolean;
  effectiveReferenceBodyweightKg: number;
  classifiedHistory: ClassifiedHistoryEntry[];
  activeHistoryCount: number;
  preservedHistoryCount: number;
  isLegacyAggregateOnly: boolean;
  hasUsablePerformance: boolean;
  prWeightKg: number | null;
  prReps: number | null;
  lastWeightKg: number | null;
  lastReps: number | null;
  lastTrainedTimestampMs: number | null;
  lastTrainedDateLabel: string | null;
  lastRecencyStatus: TemporalRecencyStatus;
  isLastUntimed: boolean;
  bioPr: BodyweightBiomechanics | null;
  bioLast: BodyweightBiomechanics | null;
}

function resolveVariantCoreMetrics(params: {
  variant: Partial<ExerciseVariant>;
  stats: ExerciseVariantStats | undefined;
  userProfile: CardioUserProfile;
  prsResetAt: number | null;
  estimated1RM?: number;
  sessionLogs?: WorkoutSessionLog[];
}): ResolvedVariantCoreMetrics {
  const { variant, stats, userProfile, prsResetAt, estimated1RM = 0, sessionLogs } = params;

  const semantics = classifyExerciseSemantics(variant);
  const metricKind = semantics.metricKind;
  const isCardio = semantics.isCardio;
  const isIsometric = semantics.isIsometric;
  const isBwStrength = semantics.supportsBodyweightBiomechanicsInUi;
  const is1RmEligible = semantics.is1RmEligible;
  const isMedBallReps = metricKind === 'med_ball_reps';
  const isNonPonderableReps =
    !isCardio &&
    !isIsometric &&
    !isBwStrength &&
    semantics.defaultUnit === 'ripetizioni';

  const unitLabel = semantics.unitLabel;
  const displayExternalUnit = semantics.displayExternalUnit;

  const hasValidProfileWeight =
    typeof userProfile?.weightKg === 'number' &&
    Number.isFinite(userProfile.weightKg) &&
    userProfile.weightKg > 30;
  const effectiveReferenceBodyweightKg = hasValidProfileWeight ? userProfile.weightKg : 75;

  const resolvedVariantId = variant.id || stats?.variantId;
  const rawHistory = stats?.history || [];
  const buildEntryDescriptor = (entry: VariantWeightHistoryEntry): TemporalSortableDescriptor => {
    const tp = resolveHistoryEntryTemporalPoint(entry);
    const sourceKind: TemporalSourceKind =
      entry.source === 'manual' ? 'manual' : entry.source === 'session' ? 'session' : 'legacy';
    return {
      timestampMs: tp.timestampMs,
      precision: tp.precision,
      localDayOrdinal: tp.localDayOrdinal,
      sourceKind,
      sessionId: entry.sessionId,
      rawDate: entry.date || '',
      secondaryIdentityKey: resolvedVariantId || '',
      contentTieKey: `${entry.maxWeight ?? 'null'}|${entry.volumeKg ?? 'null'}|${(entry.sets || [])
        .map(s => `${s.completed ? 1 : 0}:${s.weight ?? 'null'}:${s.reps ?? 'null'}`)
        .join(',')}`
    };
  };

  const unsortedClassifiedHistory = rawHistory.map(entry => {
    const tp = resolveHistoryEntryTemporalPoint(entry);
    const ts = tp.timestampMs;
    const descriptor = buildEntryDescriptor(entry);
    const validSets = hasValidCompletedSets(entry);
    const dateLabel = formatHistoryDateLabel(entry.date, entry.timestampMs);
    const volumePresentation = resolveHistoryEntryVolumePresentation({
      entry,
      variantId: resolvedVariantId,
      sessionLogs
    });

    if (prsResetAt !== null) {
      if (ts === null) {
        return {
          descriptor,
          item: {
            entry,
            classification: 'legacy_untimed_excluded' as const,
            countsTowardCurrentKpis: false,
            dateLabel,
            noteLabel: 'Record legacy senza data verificabile · Non conteggiato nei PR correnti',
            volumePresentation
          }
        };
      }
      if (ts < prsResetAt) {
        return {
          descriptor,
          item: {
            entry,
            classification: 'pre_reset_excluded' as const,
            countsTowardCurrentKpis: false,
            dateLabel,
            noteLabel: 'Storico precedente al reset · Non conteggiato nei PR correnti',
            volumePresentation
          }
        };
      }
    }

    if (!validSets) {
      return {
        descriptor,
        item: {
          entry,
          classification: 'incomplete_excluded' as const,
          countsTowardCurrentKpis: false,
          dateLabel,
          noteLabel: 'Nessuna serie completata valida',
          volumePresentation
        }
      };
    }

    if (ts === null) {
      return {
        descriptor,
        item: {
          entry,
          classification: 'legacy_untimed_active' as const,
          countsTowardCurrentKpis: true,
          dateLabel,
          noteLabel: 'Record legacy senza data verificabile',
          volumePresentation
        }
      };
    }

    return {
      descriptor,
      item: {
        entry,
        classification: 'active' as const,
        countsTowardCurrentKpis: true,
        dateLabel,
        noteLabel: null,
        volumePresentation
      }
    };
  });

  // Sort chronologically descending using deterministic permutation-invariant comparator
  const sortedWrapped = [...unsortedClassifiedHistory].sort((a, b) =>
    compareTemporalRecordsDesc(a.descriptor, b.descriptor)
  );
  const classifiedHistory: ClassifiedHistoryEntry[] = sortedWrapped.map(w => w.item);

  const activeWrapped = sortedWrapped.filter(w => w.item.countsTowardCurrentKpis);
  const activeEntries = activeWrapped.map(w => w.item);
  const activeHistoryCount = activeEntries.length;
  const preservedHistoryCount = classifiedHistory.filter(
    c =>
      c.classification === 'pre_reset_excluded' ||
      c.classification === 'legacy_untimed_excluded'
  ).length;

  const isLegacyAggregateOnly = hasUsableLegacyAggregateWithoutHistory(stats, prsResetAt);
  const hasUsablePerformance = activeHistoryCount > 0 || isLegacyAggregateOnly;

  const state: VariantPerformanceState = !hasUsablePerformance
    ? preservedHistoryCount > 0
      ? 'preserved_only'
      : 'no_performance'
    : is1RmEligible && estimated1RM > 0
    ? 'recorded_with_1rm'
    : 'recorded_no_1rm';

  let prWeightKg: number | null = null;
  let prReps: number | null = null;
  let lastWeightKg: number | null = null;
  let lastReps: number | null = null;
  let lastTrainedTimestampMs: number | null = null;
  let lastTrainedDateLabel: string | null = null;
  let lastRecencyStatus: TemporalRecencyStatus = 'empty';
  let isLastUntimed = false;

  if (activeWrapped.length > 0) {
    let computedMaxWeight = 0;
    let hasComputedMaxWeight = false;
    let computedMaxReps = 0;
    let hasComputedMaxReps = false;
    for (const activeItem of activeEntries) {
      for (const w of getCompletedSetValidWeights(activeItem.entry)) {
        if (!hasComputedMaxWeight || w > computedMaxWeight) {
          computedMaxWeight = w;
          hasComputedMaxWeight = true;
        }
      }
      for (const r of getCompletedSetValidReps(activeItem.entry)) {
        if (!hasComputedMaxReps || r > computedMaxReps) {
          computedMaxReps = r;
          hasComputedMaxReps = true;
        }
      }
    }
    prWeightKg = hasComputedMaxWeight ? computedMaxWeight : null;
    prReps = hasComputedMaxReps ? computedMaxReps : null;

    const activeMetricCandidates = activeWrapped.map(w => {
      const validW = getCompletedSetValidWeights(w.item.entry);
      const validR = getCompletedSetValidReps(w.item.entry);
      return {
        item: w.item,
        descriptor: w.descriptor,
        lastWeight: validW.length > 0 ? validW[validW.length - 1] : null,
        lastReps: validR.length > 0 ? validR[validR.length - 1] : null
      };
    });

    const recency = resolveLatestTemporalCandidate(activeMetricCandidates, {
      getDescriptor: c => c.descriptor,
      areValuesConcordant: (a, b) => a.lastWeight === b.lastWeight && a.lastReps === b.lastReps
    });
    lastRecencyStatus = recency.status;
    isLastUntimed = recency.isUntimed;

    const maximal = recency.maximalCandidates;
    const allMaxSameTs =
      maximal.length > 0 &&
      maximal[0].descriptor.timestampMs !== null &&
      maximal.every(m => m.descriptor.timestampMs === maximal[0].descriptor.timestampMs);
    const allMaxSameDay =
      maximal.length > 0 &&
      maximal[0].descriptor.localDayOrdinal !== null &&
      maximal.every(m => m.descriptor.localDayOrdinal === maximal[0].descriptor.localDayOrdinal);

    if (recency.status === 'ambiguous') {
      lastWeightKg = null;
      lastReps = null;
      if (recency.isUntimed) {
        lastTrainedTimestampMs = null;
        lastTrainedDateLabel = 'Data non disponibile';
      } else {
        lastTrainedTimestampMs = allMaxSameTs ? maximal[0].descriptor.timestampMs : null;
        lastTrainedDateLabel = allMaxSameDay
          ? formatLocalDateNumeric(maximal[0].descriptor.timestampMs)
          : 'Data non disponibile';
      }
    } else if (recency.winner !== null) {
      lastWeightKg = recency.winner.lastWeight;
      lastReps = recency.winner.lastReps;
      if (recency.status === 'untimed') {
        lastTrainedTimestampMs = null;
        lastTrainedDateLabel = 'Data non disponibile';
      } else if (recency.status === 'shared_value') {
        lastTrainedTimestampMs = allMaxSameTs ? recency.winner.descriptor.timestampMs : null;
        lastTrainedDateLabel = allMaxSameDay
          ? formatLocalDateNumeric(recency.winner.descriptor.timestampMs)
          : 'Data non disponibile';
      } else {
        lastTrainedTimestampMs = recency.winner.descriptor.timestampMs;
        lastTrainedDateLabel = formatHistoryDateLabel(
          recency.winner.item.entry.date,
          lastTrainedTimestampMs ?? undefined
        );
      }
    }
  } else if (isLegacyAggregateOnly && stats) {
    prWeightKg = toNonNegativeFiniteOrNull(stats.maxWeightKg);
    lastWeightKg = toNonNegativeFiniteOrNull(stats.lastUsedWeightKg);
    lastReps = toNonNegativeFiniteOrNull(stats.lastUsedReps);
    prReps = lastReps;
    lastTrainedTimestampMs = parseValidTimestampMs(stats.lastTrainedDate);
    lastTrainedDateLabel = formatHistoryDateLabel(stats.lastTrainedDate);
    lastRecencyStatus = lastTrainedTimestampMs !== null ? 'verified' : 'untimed';
    isLastUntimed = lastTrainedTimestampMs === null;
  }

  const bioPr: BodyweightBiomechanics | null =
    isBwStrength && prWeightKg !== null
      ? getBodyweightBiomechanics(variant, prWeightKg, userProfile)
      : null;
  const bioLast: BodyweightBiomechanics | null =
    isBwStrength && lastWeightKg !== null
      ? getBodyweightBiomechanics(variant, lastWeightKg, userProfile)
      : null;

  return {
    state,
    metricKind,
    isCardio,
    isIsometric,
    isBwStrength,
    is1RmEligible,
    isMedBallReps,
    isNonPonderableReps,
    unitLabel,
    displayExternalUnit,
    hasValidProfileWeight,
    effectiveReferenceBodyweightKg,
    classifiedHistory,
    activeHistoryCount,
    preservedHistoryCount,
    isLegacyAggregateOnly,
    hasUsablePerformance,
    prWeightKg,
    prReps,
    lastWeightKg,
    lastReps,
    lastTrainedTimestampMs,
    lastTrainedDateLabel,
    lastRecencyStatus,
    isLastUntimed,
    bioPr,
    bioLast
  };
}

export function getVariantSummaryMetrics(params: {
  variant: Partial<ExerciseVariant>;
  stats: ExerciseVariantStats | undefined;
  userProfile: CardioUserProfile;
  prsResetAt: number | null;
  estimated1RM?: number;
  sessionLogs?: WorkoutSessionLog[];
}): VariantSummaryMetrics {
  const core = resolveVariantCoreMetrics(params);

  let prValueText: string | null = null;
  let prBadgeText: string | null = null;
  let lastBadgeText: string | null = null;

  if (core.hasUsablePerformance) {
    if (core.isNonPonderableReps) {
      if (core.prReps !== null) {
        prValueText = `${core.prReps} rip`;
        prBadgeText = `PR ${prValueText}`;
      }
      if (core.lastReps !== null) {
        lastBadgeText =
          core.isMedBallReps && core.lastWeightKg !== null && core.lastWeightKg > 0
            ? `Ultimo ${core.lastReps} rip · attrezzo ${core.lastWeightKg} kg`
            : `Ultimo ${core.lastReps} rip`;
      }
    } else {
      if (core.prWeightKg !== null) {
        if (core.isBwStrength) {
          prValueText = core.prWeightKg > 0 ? `+${core.prWeightKg} kg` : '0 kg';
          prBadgeText = core.prWeightKg > 0 ? `Zavorra +${core.prWeightKg} kg` : 'Zavorra 0 kg';
        } else {
          prValueText = `${core.prWeightKg} ${core.displayExternalUnit}`;
          prBadgeText = `PR ${prValueText}`;
        }
      }
      if (core.lastWeightKg !== null) {
        if (core.isBwStrength) {
          lastBadgeText =
            core.lastWeightKg > 0 ? `Zavorra +${core.lastWeightKg} kg` : 'Zavorra 0 kg';
        } else {
        lastBadgeText = `Ultimo ${core.lastWeightKg} ${core.displayExternalUnit}`;
        }
      }
    }
    if (core.lastRecencyStatus === 'ambiguous') {
      lastBadgeText = core.isLastUntimed ? 'Non determinabile' : 'Pari data';
    }
  }

  return {
    state: core.state,
    metricKind: core.metricKind,
    isCardio: core.isCardio,
    isIsometric: core.isIsometric,
    isBwStrength: core.isBwStrength,
    is1RmEligible: core.is1RmEligible,
    isMedBallReps: core.isMedBallReps,
    isNonPonderableReps: core.isNonPonderableReps,
    unitLabel: core.unitLabel,
    displayExternalUnit: core.displayExternalUnit,
    hasUsablePerformance: core.hasUsablePerformance,
    prWeightKg: core.prWeightKg,
    prReps: core.prReps,
    lastWeightKg: core.lastWeightKg,
    lastReps: core.lastReps,
    lastTrainedTimestampMs: core.lastTrainedTimestampMs,
    lastTrainedDateLabel: core.lastTrainedDateLabel,
    lastRecencyStatus: core.lastRecencyStatus,
    bodyMassMovedKg: core.isBwStrength && core.bioLast ? core.bioLast.bodyMassMovedKg : null,
    bodyMassRatioPct:
      core.isBwStrength && core.bioLast ? Math.round(core.bioLast.ratio * 100) : null,
    prValueText,
    prBadgeText,
    lastBadgeText
  };
}

export function buildVariantPresentation(params: {
  variant: ExerciseVariant;
  stats: ExerciseVariantStats | undefined;
  userProfile: CardioUserProfile;
  prsResetAt: number | null;
  estimated1RM: number;
  sessionLogs?: WorkoutSessionLog[];
}): VariantPresentationModel {
  const { variant, stats, userProfile, prsResetAt, estimated1RM, sessionLogs } = params;

  const core = resolveVariantCoreMetrics({
    variant,
    stats,
    userProfile,
    prsResetAt,
    estimated1RM,
    sessionLogs
  });
  const {
    state,
    metricKind,
    isCardio,
    isIsometric,
    isBwStrength,
    is1RmEligible,
    isMedBallReps,
    isNonPonderableReps,
    unitLabel,
    hasValidProfileWeight,
    effectiveReferenceBodyweightKg,
    classifiedHistory,
    activeHistoryCount,
    preservedHistoryCount,
    isLegacyAggregateOnly,
    hasUsablePerformance,
    prWeightKg,
    prReps,
    lastWeightKg,
    lastReps,
    lastTrainedDateLabel,
    bioPr,
    bioLast
  } = core;

  const profileRefSuffix = hasValidProfileWeight
    ? `profilo ${userProfile.weightKg} kg`
    : 'peso di riferimento 75 kg';

  const subtitleCategory = variant.category;
  const subtitleDetails = isBwStrength
    ? hasUsablePerformance && bioLast
      ? `Corpo libero (~${bioLast.bodyMassMovedKg} kg su ${profileRefSuffix}) · ${variant.muscleGroup.replace('_', ' ')}`
      : `Corpo libero (${profileRefSuffix}) · ${variant.muscleGroup.replace('_', ' ')}`
    : `${variant.equipment.replace('_', ' ')} · ${variant.muscleGroup.replace('_', ' ')}`;
  const subtitleText = `${subtitleCategory} · ${subtitleDetails}`;

  const isNonCardioMetricInterval =
    !isCardio && (variant.defaultUnit === 'metri' || variant.defaultUnit === 'calorie');

  // KPI labels & values
  const kpi1Label = isBwStrength ? 'Max Tot.' : 'PR';
  const kpi2Label = isBwStrength ? 'Zavorra / Tot.' : 'Ultimo';
  const kpi3Label = isIsometric
    ? 'Durata'
    : isCardio
    ? 'Metrica'
    : is1RmEligible
    ? '1RM stim.'
    : isNonCardioMetricInterval
    ? 'Serie / Intervalli'
    : isMedBallReps
    ? 'Attrezzo'
    : isNonPonderableReps
    ? 'Metrica'
    : 'Ripetizioni';

  let kpi1Value = '--';
  let kpi1SubLabel: string | null = null;
  let kpi2Value = '--';
  let kpi2SubLabel: string | null = null;
  let kpi3Value = '--';

  const hasExplicitZeroRepsFromHistory =
    activeHistoryCount > 0 && lastReps !== null && lastReps === 0;
  const hasUsableReps =
    lastReps !== null && (lastReps > 0 || hasExplicitZeroRepsFromHistory);

  const isLastAmbiguous = core.lastRecencyStatus === 'ambiguous';

  if (hasUsablePerformance) {
    if (isBwStrength && bioPr && bioLast && prWeightKg !== null && lastWeightKg !== null) {
      kpi1Value = `${bioPr.effectiveLoadKg} kg`;
      kpi1SubLabel = prWeightKg > 0 ? `+${prWeightKg} kg zav.` : '0 kg zavorra';
      kpi2Value =
        lastWeightKg > 0
          ? `+${lastWeightKg} kg (${bioLast.effectiveLoadKg} kg)`
          : `0 kg (${bioLast.effectiveLoadKg} kg)`;
      if (!isIsometric && hasUsableReps && lastReps !== null) {
        kpi2SubLabel = `${lastReps} rip`;
      } else if (isIsometric && hasUsableReps && lastReps !== null) {
        kpi2SubLabel = `${lastReps} s`;
      }
    } else if (isBwStrength) {
      if (bioPr && prWeightKg !== null) {
        kpi1Value = `${bioPr.effectiveLoadKg} kg`;
        kpi1SubLabel = prWeightKg > 0 ? `+${prWeightKg} kg zav.` : '0 kg zavorra';
      }
      if (bioLast && lastWeightKg !== null) {
        kpi2Value =
          lastWeightKg > 0
            ? `+${lastWeightKg} kg (${bioLast.effectiveLoadKg} kg)`
            : `0 kg (${bioLast.effectiveLoadKg} kg)`;
      }
      if (!isIsometric && hasUsableReps && lastReps !== null) {
        kpi2SubLabel = `${lastReps} rip`;
      } else if (isIsometric && hasUsableReps && lastReps !== null) {
        kpi2SubLabel = `${lastReps} s`;
      }
    } else if (isCardio) {
      kpi1Value = prWeightKg !== null ? `${prWeightKg} ${unitLabel}` : '--';
      kpi2Value = lastWeightKg !== null ? `${lastWeightKg} ${unitLabel}` : '--';
      kpi3Value =
        variant.defaultUnit === 'calorie'
          ? 'Calorie (cal)'
          : variant.defaultUnit === 'metri'
          ? 'Distanza (m)'
          : unitLabel;
    } else if (isNonPonderableReps) {
      kpi1Value = prReps !== null ? `${prReps} rip` : '--';
      kpi1SubLabel =
        isMedBallReps && prWeightKg !== null && prWeightKg > 0
          ? `Attrezzo ${prWeightKg} kg`
          : null;
      kpi2Value = hasUsableReps && lastReps !== null ? `${lastReps} rip` : '--';
      kpi2SubLabel =
        isMedBallReps && lastWeightKg !== null && lastWeightKg > 0
          ? `Attrezzo ${lastWeightKg} kg`
          : null;
      kpi3Value = isMedBallReps
        ? lastWeightKg !== null
          ? lastWeightKg > 0
            ? `${lastWeightKg} kg`
            : 'Senza carico'
          : '--'
        : 'Corpo libero';
    } else {
      const displayExternalUnit = isIsometric ? 'kg' : unitLabel;
      kpi1Value = prWeightKg !== null ? `${prWeightKg} ${displayExternalUnit}` : '--';
      kpi2Value = lastWeightKg !== null ? `${lastWeightKg} ${displayExternalUnit}` : '--';
      if (hasUsableReps && lastReps !== null) {
        kpi2SubLabel = isIsometric
          ? `${lastReps} s`
          : isNonCardioMetricInterval
          ? `${lastReps} serie`
          : `${lastReps} rip`;
      }
    }

    if (isLastAmbiguous) {
      kpi2Value = core.isLastUntimed ? 'Non determ.' : 'Pari data';
      kpi2SubLabel = null;
    }

    if (isIsometric) {
      kpi3Value = hasUsableReps && lastReps !== null ? `${lastReps} s` : '--';
    } else if (is1RmEligible) {
      if (estimated1RM > 0) {
        kpi3Value =
          variant.defaultUnit === 'kg_lato'
            ? `${estimated1RM} kg/lato`
            : `${estimated1RM} kg`;
      } else {
        kpi3Value = '--';
      }
    } else if (!isCardio && !isNonPonderableReps) {
      if (hasUsableReps && lastReps !== null) {
        kpi3Value = isNonCardioMetricInterval ? `${lastReps}` : `${lastReps} rip`;
      } else {
        kpi3Value = '--';
      }
    }
  }

  let statusMessage: string | null = null;
  if (state === 'no_performance') {
    statusMessage = 'Nessuna prestazione registrata';
  } else if (state === 'preserved_only') {
    statusMessage = 'Storico conservato · non conteggiato nei PR correnti';
  } else if (state === 'recorded_no_1rm') {
    statusMessage = 'Prestazioni registrate · 1RM non calcolabile';
  }

  let lastPerformanceLine: string | null = null;
  if (hasUsablePerformance) {
    if (isLastAmbiguous) {
      lastPerformanceLine = core.isLastUntimed
        ? 'Ultima: Non determinabile (storico senza data)'
        : lastTrainedDateLabel && lastTrainedDateLabel !== 'Data non disponibile'
        ? `Ultima: Pari data · ${lastTrainedDateLabel}`
        : 'Ultima: Pari data (recenza non determinabile)';
    } else {
      const parts: string[] = [];
      if (isBwStrength) {
        if (lastWeightKg !== null) {
          const zavorraStr = lastWeightKg > 0 ? `+${lastWeightKg} kg zavorra` : '0 kg zavorra';
          if (hasUsableReps && lastReps !== null) {
            parts.push(`${zavorraStr} × ${lastReps} ${isIsometric ? 's' : 'rip'}`);
          } else {
            parts.push(zavorraStr);
          }
        } else if (hasUsableReps && lastReps !== null) {
          parts.push(`${lastReps} ${isIsometric ? 's' : 'rip'}`);
        }
      } else if (isCardio) {
        if (lastWeightKg !== null) {
          parts.push(`${lastWeightKg} ${unitLabel}`);
        } else if (hasUsableReps && lastReps !== null) {
          parts.push(`${lastReps} serie`);
        }
      } else if (isNonPonderableReps) {
        if (hasUsableReps && lastReps !== null) {
          parts.push(
            isMedBallReps && lastWeightKg !== null && lastWeightKg > 0
              ? `${lastReps} rip · attrezzo ${lastWeightKg} kg`
              : `${lastReps} rip`
          );
        } else if (isMedBallReps && lastWeightKg !== null && lastWeightKg > 0) {
          parts.push(`Attrezzo ${lastWeightKg} kg`);
        }
      } else {
        const extUnit = isIsometric ? 'kg' : unitLabel;
        if (lastWeightKg !== null && hasUsableReps && lastReps !== null) {
          parts.push(
            `${lastWeightKg} ${extUnit} × ${lastReps} ${
              isIsometric ? 's' : isNonCardioMetricInterval ? 'serie' : 'rip'
            }`
          );
        } else if (lastWeightKg !== null) {
          parts.push(`${lastWeightKg} ${extUnit}`);
        } else if (hasUsableReps && lastReps !== null) {
          parts.push(
            `${lastReps} ${isIsometric ? 's' : isNonCardioMetricInterval ? 'serie' : 'rip'}`
          );
        }
      }

      if (lastTrainedDateLabel && parts.length > 0) {
        parts.push(lastTrainedDateLabel);
      }

      if (parts.length > 0) {
        lastPerformanceLine = `Ultima: ${parts.join(' · ')}`;
      }
    }
  }

  // Manual modal configuration coherent with defaultUnit and zero preservation (C81-04 / C81-05)
  const defaultNewWeight = isBwStrength
    ? 0
    : isCardio || variant.defaultUnit === 'metri' || variant.defaultUnit === 'calorie'
    ? 1
    : variant.defaultUnit === 'ripetizioni'
    ? 0
    : 20;

  const initialWeight =
    hasUsablePerformance && lastWeightKg !== null ? lastWeightKg : defaultNewWeight;

  const defaultNewReps =
    isIsometric || variant.defaultUnit === 'secondi'
      ? 45
      : isCardio ||
        variant.defaultUnit === 'metri' ||
        variant.defaultUnit === 'calorie' ||
        variant.defaultUnit === 'ripetizioni'
      ? 1
      : isBwStrength
      ? 10
      : 5;
  const initialReps =
    hasUsablePerformance && hasUsableReps && lastReps !== null
      ? lastReps
      : defaultNewReps;

  const weightLabel = isBwStrength
    ? 'Zavorra aggiuntiva (kg · 0 = solo corpo libero)'
    : variant.defaultUnit === 'kg_lato'
    ? 'Carico per lato (kg/lato)'
    : variant.defaultUnit === 'calorie'
    ? 'Calorie registrate (cal)'
    : variant.defaultUnit === 'metri'
    ? 'Distanza registrata (m)'
    : variant.defaultUnit === 'ripetizioni'
    ? 'Carico attrezzo (kg · 0 = senza carico)'
    : 'Carico sollevato (kg)';

  const repsLabel =
    isIsometric || variant.defaultUnit === 'secondi'
      ? 'Durata (secondi)'
      : isCardio || variant.defaultUnit === 'metri' || variant.defaultUnit === 'calorie'
      ? 'Serie / Intervalli'
      : 'Ripetizioni eseguite';

  const weightStep =
    variant.defaultUnit === 'calorie'
      ? variant.suggestedStepKg || 5
      : variant.defaultUnit === 'metri'
      ? variant.suggestedStepKg || 50
      : variant.defaultUnit === 'ripetizioni' && !isBwStrength
      ? variant.suggestedStepKg || 1
      : variant.suggestedStepKg || (variant.equipment === 'manubri' ? 2 : 2.5);

  const allowDecimalWeight =
    variant.defaultUnit === 'kg' ||
    variant.defaultUnit === 'kg_lato' ||
    isBwStrength ||
    variant.defaultUnit === 'ripetizioni';

  return {
    state,
    metricKind,
    isCardio,
    isIsometric,
    isBwStrength,
    is1RmEligible,
    isMedBallReps,
    isNonPonderableReps,
    unitLabel,
    hasUsablePerformance,
    hasValidProfileWeight,
    effectiveReferenceBodyweightKg,
    subtitleText,
    subtitleCategory,
    subtitleDetails,
    kpi1Label,
    kpi1Value,
    kpi1SubLabel,
    kpi2Label,
    kpi2Value,
    kpi2SubLabel,
    kpi3Label,
    kpi3Value,
    statusMessage,
    lastPerformanceLine,
    prWeightKg,
    prReps,
    lastWeightKg,
    lastReps,
    lastTrainedDateLabel,
    lastRecencyStatus: core.lastRecencyStatus,
    activeHistoryCount,
    preservedHistoryCount,
    isLegacyAggregateOnly,
    classifiedHistory,
    manualModalConfig: {
      weightLabel,
      repsLabel,
      initialWeight,
      initialReps,
      weightStep,
      allowDecimalWeight,
      bwReferenceKg: isBwStrength ? effectiveReferenceBodyweightKg : null,
      bwMovedKg: isBwStrength && bioLast ? bioLast.bodyMassMovedKg : null
    }
  };
}

export interface ExpandedHistoryPrimaryMetric {
  text: string;
  statusLabel: string | null;
  ariaLabel: string;
  hasRecoverableRawValue: boolean;
  isVerified: boolean;
}

function formatRawPrimaryNumber(value: number): string {
  return String(Math.round(value * 100) / 100);
}

function formatUnitlessRawPerformance(entry: VariantWeightHistoryEntry): string | null {
  const validWeights = getCompletedSetValidWeights(entry);
  const validReps = getCompletedSetValidReps(entry);
  const entryMaxWeight = toNonNegativeFiniteOrNull(entry.maxWeight);
  const rawWeight =
    entryMaxWeight ?? (validWeights.length > 0 ? Math.max(...validWeights) : null);
  const maxRepsOrSec = validReps.length > 0 ? Math.max(...validReps) : null;

  if (rawWeight === null && maxRepsOrSec === null) {
    return null;
  }
  if ((rawWeight === null || rawWeight === 0) && (maxRepsOrSec === null || maxRepsOrSec === 0)) {
    return null;
  }
  if (rawWeight !== null && maxRepsOrSec !== null && maxRepsOrSec > 0) {
    return `${formatRawPrimaryNumber(rawWeight)} × ${formatRawPrimaryNumber(maxRepsOrSec)}`;
  }
  if (rawWeight === null && maxRepsOrSec !== null) {
    return `— × ${formatRawPrimaryNumber(maxRepsOrSec)}`;
  }
  return formatRawPrimaryNumber(rawWeight!);
}

export function resolveExpandedHistoryPrimaryMetric(
  entry: VariantWeightHistoryEntry,
  semanticContext: PrimaryMetricSemanticContext
): ExpandedHistoryPrimaryMetric {
  if (semanticContext.status === 's1_resolved') {
    const snapshot = semanticContext.snapshot;
    const validWeights = getCompletedSetValidWeights(entry);
    const validReps = getCompletedSetValidReps(entry);
    const effectiveMaxWeight =
      toNonNegativeFiniteOrNull(entry.maxWeight) ??
      (validWeights.length > 0 ? Math.max(...validWeights) : null);
    const maxRepsOrSec = validReps.length > 0 ? Math.max(...validReps) : null;

    const isIsometric = snapshot.metricKind === 'isometric';
    const isBwIso =
      isIsometric &&
      (snapshot.equipment === 'corpo libero' ||
        snapshot.equipment === 'sbarra' ||
        snapshot.equipment === 'box_plyo');
    const isBwStrength = snapshot.isDynamicBodyweightStrength || isBwIso;
    const unitLabel = getSemanticUnitLabel(snapshot.defaultUnit);

    let text = '—';
    if (isBwStrength) {
      if (effectiveMaxWeight !== null) {
        const hasConfirmedSource = entry.source === 'session' || entry.source === 'manual';
        const weightPart = hasConfirmedSource
          ? effectiveMaxWeight > 0
            ? `+${effectiveMaxWeight} kg zavorra`
            : '0 kg zavorra'
          : effectiveMaxWeight > 0
          ? `+${effectiveMaxWeight} kg carico est.`
          : '0 kg carico est.';

        if (isIsometric && maxRepsOrSec !== null) {
          text = `${weightPart} · ${maxRepsOrSec} s`;
        } else if (!isIsometric && maxRepsOrSec !== null) {
          text = `${weightPart} · ${maxRepsOrSec} rip`;
        } else {
          text = weightPart;
        }
      } else if (maxRepsOrSec !== null) {
        text = isIsometric ? `${maxRepsOrSec} s` : `${maxRepsOrSec} rip`;
      }
    } else if (isIsometric) {
      if (effectiveMaxWeight !== null && maxRepsOrSec !== null) {
        text = `${effectiveMaxWeight} kg · ${maxRepsOrSec} s`;
      } else if (effectiveMaxWeight !== null) {
        text = `${effectiveMaxWeight} kg`;
      } else if (maxRepsOrSec !== null) {
        text = `${maxRepsOrSec} s`;
      }
    } else if (snapshot.defaultUnit === 'ripetizioni') {
      if (snapshot.metricKind === 'med_ball_reps') {
        if (effectiveMaxWeight !== null && effectiveMaxWeight > 0 && maxRepsOrSec !== null) {
          text = `${maxRepsOrSec} rip · attrezzo ${effectiveMaxWeight} kg`;
        } else if (maxRepsOrSec !== null) {
          text = `${maxRepsOrSec} rip`;
        } else if (effectiveMaxWeight !== null && effectiveMaxWeight > 0) {
          text = `Attrezzo ${effectiveMaxWeight} kg`;
        }
      } else if (maxRepsOrSec !== null) {
        text = `${maxRepsOrSec} rip`;
      }
    } else {
      if (effectiveMaxWeight !== null) {
        text = `${effectiveMaxWeight} ${unitLabel}`;
      } else if (maxRepsOrSec !== null) {
        const repsSuffix =
          snapshot.metricKind === 'cardio' ||
          snapshot.defaultUnit === 'metri' ||
          snapshot.defaultUnit === 'calorie'
            ? 'serie'
            : 'rip';
        text = `— · ${maxRepsOrSec} ${repsSuffix}`;
      }
    }

    if (text === '—') {
      return {
        text: '—',
        statusLabel: 'Dati set incompleti',
        ariaLabel: 'Prestazione non disponibile: dati set incompleti',
        hasRecoverableRawValue: false,
        isVerified: false
      };
    }

    return {
      text,
      statusLabel: null,
      ariaLabel: `Prestazione verificata: ${text}`,
      hasRecoverableRawValue: true,
      isVerified: true
    };
  }

  if (semanticContext.status === 's1_unresolved') {
    const raw = formatUnitlessRawPerformance(entry);
    return {
      text: raw ?? '—',
      statusLabel: 'Variante non risolta',
      ariaLabel: raw
        ? `Valore storico non risolto (${raw}) — Variante non risolta`
        : 'Prestazione non disponibile: variante non risolta',
      hasRecoverableRawValue: raw !== null,
      isVerified: false
    };
  }

  if (semanticContext.status === 's2') {
    const raw = formatUnitlessRawPerformance(entry);
    if (raw !== null) {
      return {
        text: raw,
        statusLabel: 'Valore storico — unità non verificabile',
        ariaLabel: `Valore storico (${raw}) — unità non verificabile`,
        hasRecoverableRawValue: true,
        isVerified: false
      };
    }
    return {
      text: '—',
      statusLabel: 'Semantica non verificabile',
      ariaLabel: 'Prestazione non disponibile: semantica non verificabile',
      hasRecoverableRawValue: false,
      isVerified: false
    };
  }

  // semanticContext.status === 's3'
  const raw = formatUnitlessRawPerformance(entry);
  return {
    text: raw ?? '—',
    statusLabel: 'Snapshot non valido',
    ariaLabel: raw
      ? `Valore storico grezzo (${raw}) — Snapshot non valido`
      : 'Prestazione non disponibile: snapshot non valido',
    hasRecoverableRawValue: raw !== null,
    isVerified: false
  };
}

export function formatExpandedHistoryPrimaryValue(
  entry: VariantWeightHistoryEntry,
  semanticContext: PrimaryMetricSemanticContext
): string {
  return resolveExpandedHistoryPrimaryMetric(entry, semanticContext).text;
}
