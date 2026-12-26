import { jsPDF } from 'jspdf';
import {
  CardioUserProfile,
  ExerciseCategory,
  ExerciseLogItem,
  ExerciseMetricKind,
  ExerciseVariant,
  ExerciseVariantStats,
  ResolvedExerciseSemanticSnapshot,
  UnresolvedExerciseSemanticSnapshot,
  VariantWeightHistoryEntry,
  WorkoutSessionLog
} from '../types/workout';
import { calculateSessionCalories } from './calorieCalculator';
import { getSemanticUnitLabel } from './exerciseSemantics';
import { getRealHeartRateSessionMetrics } from './heartRateZones';
import {
  HistoryVolumeAggregationSummary,
  HistoryVolumePresentation,
  resolveHistoryEntryVolumePresentation,
  resolveSessionBlocksVolumePresentation,
  summarizeHistoryVolumeSemantics
} from './volumePresentation';
import { isValidExerciseSemanticSnapshot } from './weightStats';
import {
  compareTemporalRecordsAsc,
  formatLocalDateShort,
  formatLocalIsoDateStamp,
  getHistoryEntryTimestampMs,
  isTemporalPointInTimeWindow,
  resolveHistoryEntryTemporalPoint,
  resolveLatestTemporalCandidate,
  resolveSessionTemporalPoint,
  resolveTimeWindowStartMs,
  sortSessionsChronoDesc,
  TemporalPrecision,
  TemporalSortableDescriptor,
  TemporalSourceKind,
  TimeFilterOption
} from './temporal';

export type ExerciseTypeFilterOption =
  | 'all'
  | 'corpo_libero'
  | 'fondamentale'
  | 'metabolico'
  | 'braccia'
  | 'core'
  | 'accessorio'
  | 'funzionale'
  | 'cardio';

export interface PdfExportOptions {
  sessionLogs: WorkoutSessionLog[];
  variants: ExerciseVariant[];
  variantWeights: Record<string, ExerciseVariantStats>;
  timeFilterLabel: string;
  exerciseTypeFilterLabel: string;
  athleteName?: string;
  userProfile?: CardioUserProfile;
  exerciseTypeFilter?: ExerciseTypeFilterOption;
  timeFilter?: TimeFilterOption;
  timeWindowStartMs?: number | null;
  referenceNowMs?: number;
  prsResetAt?: number | null;
  allSessionIds?: Iterable<string>;
}

export type PdfExerciseSemanticStatus =
  | 's1_resolved'
  | 's1_unresolved'
  | 's2'
  | 's3';

export type LatestMetricRecencyState =
  | 'verified'
  | 'tie_broken'
  | 'shared_value'
  | 'untimed'
  | 'ambiguous';

export interface ExerciseHistoryPoint {
  date: string;
  timestampMs: number | null;
  temporalPrecision?: TemporalPrecision;
  dateLabel: string;
  sourceKind?: TemporalSourceKind;
  sessionId?: string;
  blockIndex?: number;
  semanticStatus: PdfExerciseSemanticStatus;
  /** Primary numeric value plotted on chart when S1 verified unit is known; 0 otherwise. */
  primaryChartValue: number;
  /** Secondary numeric value plotted on chart when S1 verified unit is known; 0 otherwise. */
  secondaryChartValue: number;
  rawMaxWeight: number | null;
  maxDurationOrReps: number | null;
  verifiedVolumeKg: number | null;
  verifiedVolumeKgPerSide: number | null;
  unverifiedHistoricalVolumeUnknownUnit: number | null;
  metricAmount: number | null;
  setsCount: number;
  totalReps: number | null;
  primaryLabel: string;
  secondaryLabel: string;
  statusLabel: string | null;
  biometricsNote: string | null;
}

export interface ExercisePdfData {
  aggregateKey: string;
  variantId: string;
  variantName: string;
  semanticStatus: PdfExerciseSemanticStatus;
  category?: ExerciseCategory;
  categoryLabel: string;
  variantResolved: boolean;
  isVerified: boolean;
  defaultUnit?: ExerciseVariant['defaultUnit'];
  metricKind?: ExerciseMetricKind;
  isDynamicBodyweightStrength: boolean;
  isIsometric: boolean;
  isWeightedKg: boolean;
  isWeightedPerSide: boolean;
  /** Verified S1 ponderable volume in kg (non-per-side). Never mixes kg/lato or S2/S3. */
  verifiedVolumeKg: number;
  /** Verified S1 ponderable volume in kg/lato (per-side). Never multiplied by 2. */
  verifiedVolumeKgPerSide: number;
  hasIncompleteVolumeData?: boolean;
  /** Recoverable S2 historical volume whose original unit cannot be verified. */
  unverifiedHistoricalVolumeUnknownUnit: number;
  totalMetricAmount: number | null;
  totalSets: number;
  totalReps: number | null;
  rawMaxWeight: number | null;
  rawLastWeight: number | null;
  maxDurationOrReps: number | null;
  lastDurationOrReps: number | null;
  latestMetricRecency?: LatestMetricRecencyState;
  maxValueLabel: string;
  lastValueLabel: string;
  volumeOrMetricLabel: string;
  statusLabel: string | null;
  biometricsNote: string | null;
  chartCanRenderScale: boolean;
  chartPrimaryAxisLabel: string;
  chartSecondaryAxisLabel: string;
  chartPointUnitSuffix: string;
  history: ExerciseHistoryPoint[];
}

export interface WorkoutPdfReportData {
  totalSessions: number;
  totalDurationSec: number;
  totalActualRestSec: number;
  totalRestPeriods: number;
  avgRestSec: number;
  totalCardioMinutes: number;
  totalCardioCalories: number;
  totalCardioMeters: number;
  totalMetconRounds: number;
  totalMetconSessions: number;
  totalMetconIntervalSessions: number;
  totalMetconIntervalStationsCompleted: number;
  totalMetconIntervalStationsTotal: number;
  /** Verified S1 ponderable volume in kg (non-per-side). Strictly separated from kg/lato and S2/S3. */
  verifiedVolumeKg: number;
  /** Verified S1 ponderable volume in kg/lato. Never merged into kg or multiplied by 2. */
  verifiedVolumeKgPerSide: number;
  /** Recoverable S2 historical volume with unknown unit. Strictly separated from verified totals. */
  unverifiedHistoricalVolumeUnknownUnit: number;
  volumeSummary: HistoryVolumeAggregationSummary;
  hasIncompletePonderableData?: boolean;
  totalSetsCompleted: number;
  hrSessionsCount: number;
  avgBpmOverall: number;
  exercises: ExercisePdfData[];
}

type BlockSemanticClassification =
  | { status: 's1_resolved'; snapshot: ResolvedExerciseSemanticSnapshot }
  | { status: 's1_unresolved'; snapshot: UnresolvedExerciseSemanticSnapshot }
  | { status: 's2' }
  | { status: 's3' };

function toFiniteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function formatNumberTrimmed(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const rounded = Math.round(value * 10) / 10;
  return String(rounded);
}

function formatRawUnitlessNumber(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const rounded = Math.round(value * 100) / 100;
  return String(rounded);
}

function formatDateLabelSafe(rawDate?: string, timestampMs?: number | null): string {
  const canonicalTs =
    typeof timestampMs === 'number' && Number.isFinite(timestampMs) && timestampMs > 0
      ? timestampMs
      : getHistoryEntryTimestampMs({
          timestampMs: undefined,
          date: typeof rawDate === 'string' ? rawDate : ''
        });
  return formatLocalDateShort(canonicalTs);
}

function buildPointTemporalDescriptor(
  point: Pick<
    ExerciseHistoryPoint,
    | 'date'
    | 'timestampMs'
    | 'temporalPrecision'
    | 'sourceKind'
    | 'sessionId'
    | 'blockIndex'
    | 'rawMaxWeight'
    | 'setsCount'
    | 'totalReps'
    | 'verifiedVolumeKg'
    | 'verifiedVolumeKgPerSide'
    | 'unverifiedHistoricalVolumeUnknownUnit'
  >,
  secondaryIdentityKey?: string
): TemporalSortableDescriptor {
  const fromDate = resolveHistoryEntryTemporalPoint({
    timestampMs: undefined,
    date: point.date || ''
  });
  const hasNumericTs =
    typeof point.timestampMs === 'number' &&
    Number.isFinite(point.timestampMs) &&
    point.timestampMs > 0;
  const ts = hasNumericTs ? point.timestampMs : fromDate.timestampMs;
  const precision: TemporalPrecision =
    ts === null
      ? 'untimed'
      : point.temporalPrecision ??
        (fromDate.precision === 'date-only' && !hasNumericTs
          ? 'date-only'
          : fromDate.precision === 'date-only' && fromDate.timestampMs === ts
          ? 'date-only'
          : 'instant');
  return {
    timestampMs: ts,
    precision,
    sourceKind: point.sourceKind ?? (point.sessionId ? 'session' : 'legacy'),
    sessionId: point.sessionId,
    blockIndex: point.blockIndex,
    rawDate: point.date || '',
    secondaryIdentityKey: secondaryIdentityKey ?? '',
    contentTieKey: `${point.rawMaxWeight ?? 'null'}|${point.setsCount}|${point.totalReps ?? 'null'}|${point.verifiedVolumeKg ?? 'null'}|${point.verifiedVolumeKgPerSide ?? 'null'}|${point.unverifiedHistoricalVolumeUnknownUnit ?? 'null'}`
  };
}

/**
 * Selects up to `limit` most recent dated points in descending chronological order (newest first).
 * Untimed records (timestampMs === null) are never treated as recent dated sessions.
 */
export function selectRecentPdfHistory(
  history: readonly ExerciseHistoryPoint[],
  limit = 4
): ExerciseHistoryPoint[] {
  const dated = (history || [])
    .map(point => ({
      point,
      desc: buildPointTemporalDescriptor(point)
    }))
    .filter(item => item.desc.timestampMs !== null);

  dated.sort((a, b) => -compareTemporalRecordsAsc(a.desc, b.desc));
  return dated.slice(0, limit).map(item => item.point);
}

/**
 * Returns dated history points sorted chronologically ascending (oldest -> newest) for the evolution chart.
 * Untimed records (timestampMs === null) are excluded from the time curve so they never land on 1970.
 */
export function getSortedChartHistoryPoints(
  history: readonly ExerciseHistoryPoint[]
): ExerciseHistoryPoint[] {
  const dated = (history || [])
    .map(point => ({
      point,
      desc: buildPointTemporalDescriptor(point)
    }))
    .filter(item => item.desc.timestampMs !== null);

  dated.sort((a, b) => compareTemporalRecordsAsc(a.desc, b.desc));
  return dated.map(item => item.point);
}

function classifyExerciseBlockSemantics(ex: ExerciseLogItem): BlockSemanticClassification {
  if (ex.semanticSnapshot === undefined) {
    return { status: 's2' };
  }
  if (!isValidExerciseSemanticSnapshot(ex.semanticSnapshot)) {
    return { status: 's3' };
  }
  if (ex.semanticSnapshot.variantResolved) {
    return { status: 's1_resolved', snapshot: ex.semanticSnapshot };
  }
  return { status: 's1_unresolved', snapshot: ex.semanticSnapshot };
}

export function isExecutedCardioLog(
  c?: WorkoutSessionLog['cardioLog'] | null
): c is NonNullable<WorkoutSessionLog['cardioLog']> {
  return Boolean(
    c &&
      c.executionStatus !== 'planned' &&
      c.executionStatus !== 'skipped' &&
      ((c.durationMin || 0) > 0 ||
        (c.caloriesKcal || 0) > 0 ||
        (c.distanceMeters || 0) > 0 ||
        c.executionStatus === 'completed' ||
        c.executionStatus === 'started')
  );
}

export function getIntervalMetconStationMetrics(
  m?: Pick<
    NonNullable<WorkoutSessionLog['metconLog']>,
    'intervalState' | 'completionRecord'
  > | null
): { completedCount: number; skippedCount: number; totalCount: number } | null {
  if (!m) return null;
  const results = m.intervalState?.stationResults ?? m.completionRecord?.stationResults;
  if (!results || results.length === 0) return null;
  let completedCount = 0;
  let skippedCount = 0;
  for (const s of results) {
    if (s.status === 'completed_by_timer' || s.status === 'confirmed_manual') {
      completedCount++;
    } else if (s.status === 'skipped') {
      skippedCount++;
    }
  }
  return {
    completedCount,
    skippedCount,
    totalCount: results.length
  };
}

export function isExecutedMetconLog(
  m?: WorkoutSessionLog['metconLog'] | null
): m is NonNullable<WorkoutSessionLog['metconLog']> {
  return Boolean(
    m &&
      ((m.executionStatus === 'planned' && !m.activeTimerStartedAt) ||
      m.executionStatus === 'skipped'
        ? false
        : (m.elapsedTimeSec || 0) > 0 ||
          (m.roundsCompleted || 0) > 0 ||
          (m.partialReps || 0) > 0 ||
          Boolean(m.finishedBeforeCap) ||
          Boolean(m.intervalState?.stationResults?.some(s => s.status !== 'pending')) ||
          Boolean(m.completionRecord?.stationResults?.some(s => s.status !== 'pending')) ||
          m.executionStatus === 'completed' ||
          m.executionStatus === 'started')
  );
}

export function resolveSessionCaloriesKcal(
  session: WorkoutSessionLog,
  variants: ExerciseVariant[],
  userProfile?: CardioUserProfile
): number {
  return (
    session.estimatedCaloriesKcal ??
    calculateSessionCalories(session, variants, userProfile).totalKcal
  );
}

export function matchesExerciseTypeFilterSnapshotOnly(
  ex: ExerciseLogItem,
  filter: ExerciseTypeFilterOption
): boolean {
  if (filter === 'all') return true;
  const blockState = classifyExerciseBlockSemantics(ex);
  if (blockState.status !== 's1_resolved') {
    return false;
  }
  if (filter === 'corpo_libero') {
    return blockState.snapshot.isDynamicBodyweightStrength;
  }
  return blockState.snapshot.category === filter;
}

function findMatchingSessionHistoryEntry(
  variantWeights: Record<string, ExerciseVariantStats>,
  variantId: string,
  sessionId: string
): VariantWeightHistoryEntry | undefined {
  if (!variantId || !sessionId) return undefined;
  const direct = variantWeights[variantId];
  const stats: ExerciseVariantStats | undefined =
    direct && (!direct.variantId || direct.variantId === variantId)
      ? direct
      : Object.values(variantWeights).find(vw => vw.variantId === variantId);
  if (!stats || !Array.isArray(stats.history)) return undefined;
  return stats.history.find(
    h => h.source === 'session' && h.sessionId === sessionId
  );
}

function buildFallbackSessionHistoryEntry(
  session: WorkoutSessionLog
): VariantWeightHistoryEntry {
  return {
    date: session.date,
    sessionId: session.id,
    source: 'session',
    sets: [],
    maxWeight: 0,
    volumeKg: 0
  };
}

function resolveSingleBlockVolumePresentation(
  session: WorkoutSessionLog,
  ex: ExerciseLogItem,
  variantWeights: Record<string, ExerciseVariantStats>,
  attributedS2VariantIds: Set<string>
): HistoryVolumePresentation {
  const blockState = classifyExerciseBlockSemantics(ex);
  const fallbackEntry = buildFallbackSessionHistoryEntry(session);

  if (blockState.status === 's2' && ex.variantId && !attributedS2VariantIds.has(ex.variantId)) {
    const matchedEntry = findMatchingSessionHistoryEntry(variantWeights, ex.variantId, session.id);
    if (matchedEntry) {
      attributedS2VariantIds.add(ex.variantId);
      return resolveSessionBlocksVolumePresentation([ex], matchedEntry);
    }
  }

  return resolveSessionBlocksVolumePresentation([ex], fallbackEntry);
}

function buildSnapshotBiometricsNote(
  snap: ResolvedExerciseSemanticSnapshot
): string | null {
  if (
    snap.isDynamicBodyweightStrength &&
    typeof snap.bodyweightKgUsed === 'number' &&
    Number.isFinite(snap.bodyweightKgUsed)
  ) {
    const heightPart =
      typeof snap.heightCmUsed === 'number' && Number.isFinite(snap.heightCmUsed)
        ? ` · ${snap.heightCmUsed} cm`
        : '';
    return `Storico su profilo ${snap.bodyweightKgUsed} kg${heightPart}`;
  }
  return null;
}

function formatPrimaryValueFromPresentation(params: {
  pres: HistoryVolumePresentation;
  rawWeight: number | null;
  durationOrReps: number | null;
}): string {
  const { pres, rawWeight, durationOrReps } = params;
  const ctx = pres.primaryMetricContext;

  if (ctx.status === 's1_resolved') {
    const snap = ctx.snapshot;
    const unitLabel = getSemanticUnitLabel(snap.defaultUnit);

    if (
      snap.metricKind === 'cardio' ||
      snap.defaultUnit === 'calorie' ||
      snap.defaultUnit === 'metri' ||
      snap.metricKind === 'carry'
    ) {
      return rawWeight !== null ? `${rawWeight} ${unitLabel}` : '—';
    }

    if (snap.metricKind === 'isometric') {
      if (durationOrReps === null) {
        return rawWeight !== null && rawWeight > 0 ? `+${rawWeight} kg · —` : '—';
      }
      return rawWeight !== null && rawWeight > 0
        ? `+${rawWeight} kg · ${durationOrReps} s`
        : `${durationOrReps} s`;
    }

    if (snap.isDynamicBodyweightStrength) {
      const extLabel =
        rawWeight === null ? '—' : rawWeight > 0 ? `+${rawWeight} kg zav.` : '0 kg zav.';
      if (durationOrReps === null) return extLabel;
      return `${extLabel} · ${durationOrReps} rip`;
    }

    if (snap.volumeSemantics === 'ponderable') {
      const unit =
        snap.metricKind === 'weighted_per_side' || snap.defaultUnit === 'kg_lato'
          ? 'kg/lato'
          : 'kg';
      return rawWeight !== null ? `${rawWeight} ${unit}` : '—';
    }

    // Non-ponderable reps / med-ball: never fabricate 'kg'
    if (durationOrReps === null) {
      return rawWeight !== null && rawWeight > 0 ? `${rawWeight} · —` : '—';
    }
    return rawWeight !== null && rawWeight > 0
      ? `${rawWeight} · ${durationOrReps} rip`
      : `${durationOrReps} rip`;
  }

  // S1 unresolved, S2, S3: preserve raw values without attributing any unit
  if (rawWeight === null && durationOrReps === null) return '—';
  if (rawWeight === null) return `— × ${formatRawUnitlessNumber(durationOrReps!)}`;
  if (durationOrReps === null) return `${formatRawUnitlessNumber(rawWeight)}`;
  return durationOrReps > 0 || durationOrReps === 0
    ? `${formatRawUnitlessNumber(rawWeight)} × ${formatRawUnitlessNumber(durationOrReps)}`
    : `${formatRawUnitlessNumber(rawWeight)}`;
}

function formatVolumeOrMetricLabel(params: {
  semanticStatus: PdfExerciseSemanticStatus;
  snapshot?: ResolvedExerciseSemanticSnapshot;
  verifiedVolumeKg: number | null;
  verifiedVolumeKgPerSide: number | null;
  unverifiedHistoricalVolumeUnknownUnit: number;
  totalMetricAmount: number | null;
  totalReps: number | null;
  totalSets: number;
}): string {
  const {
    semanticStatus,
    snapshot,
    verifiedVolumeKg,
    verifiedVolumeKgPerSide,
    unverifiedHistoricalVolumeUnknownUnit,
    totalMetricAmount,
    totalReps,
    totalSets
  } = params;

  if (semanticStatus === 's1_resolved' && snapshot) {
    if (snapshot.defaultUnit === 'calorie') {
      return totalMetricAmount !== null ? `${totalMetricAmount.toLocaleString()} cal` : '—';
    }
    if (snapshot.defaultUnit === 'metri') {
      return totalMetricAmount !== null ? `${totalMetricAmount.toLocaleString()} m` : '—';
    }
    if (snapshot.metricKind === 'isometric') {
      return totalReps !== null ? `${totalReps.toLocaleString()} s` : '—';
    }
    if (snapshot.metricKind === 'carry') {
      return `${totalSets} serie`;
    }
    if (snapshot.volumeSemantics === 'ponderable') {
      if (snapshot.metricKind === 'weighted_per_side' || snapshot.defaultUnit === 'kg_lato') {
        return verifiedVolumeKgPerSide !== null
          ? `${verifiedVolumeKgPerSide.toLocaleString()} kg/lato`
          : '—';
      }
      return verifiedVolumeKg !== null ? `${verifiedVolumeKg.toLocaleString()} kg` : '—';
    }
    return totalReps !== null ? `${totalReps.toLocaleString()} rip` : '—';
  }

  if (semanticStatus === 's1_unresolved') {
    return 'Variante non risolta';
  }
  if (semanticStatus === 's3') {
    return 'Snapshot non valido';
  }
  if (unverifiedHistoricalVolumeUnknownUnit > 0) {
    return `~${formatNumberTrimmed(unverifiedHistoricalVolumeUnknownUnit)} non verif.`;
  }
  return 'Non verificabile';
}

function getChartMetaForSnapshot(
  semanticStatus: PdfExerciseSemanticStatus,
  snapshot?: ResolvedExerciseSemanticSnapshot
): {
  chartCanRenderScale: boolean;
  primaryAxisLabel: string;
  secondaryAxisLabel: string;
  pointUnitSuffix: string;
} {
  if (semanticStatus !== 's1_resolved' || !snapshot) {
    return {
      chartCanRenderScale: false,
      primaryAxisLabel: '',
      secondaryAxisLabel: '',
      pointUnitSuffix: ''
    };
  }

  if (snapshot.defaultUnit === 'calorie') {
    return {
      chartCanRenderScale: true,
      primaryAxisLabel: 'Calorie (cal)',
      secondaryAxisLabel: 'Totale seduta (cal)',
      pointUnitSuffix: 'cal'
    };
  }
  if (snapshot.defaultUnit === 'metri') {
    return {
      chartCanRenderScale: true,
      primaryAxisLabel: 'Distanza (m)',
      secondaryAxisLabel: 'Distanza totale (m)',
      pointUnitSuffix: 'm'
    };
  }
  if (snapshot.metricKind === 'isometric') {
    return {
      chartCanRenderScale: true,
      primaryAxisLabel: 'Durata Max (s)',
      secondaryAxisLabel: 'Durata Totale (s)',
      pointUnitSuffix: 's'
    };
  }
  if (snapshot.isDynamicBodyweightStrength) {
    return {
      chartCanRenderScale: true,
      primaryAxisLabel: 'Zavorra Max (kg)',
      secondaryAxisLabel: 'Volume Storico (kg)',
      pointUnitSuffix: 'kg'
    };
  }
  if (snapshot.volumeSemantics === 'ponderable') {
    const unit =
      snapshot.metricKind === 'weighted_per_side' || snapshot.defaultUnit === 'kg_lato'
        ? 'kg/lato'
        : 'kg';
    return {
      chartCanRenderScale: true,
      primaryAxisLabel: `Carico Massimo (${unit})`,
      secondaryAxisLabel: `Tonnellaggio Volume (${unit})`,
      pointUnitSuffix: unit
    };
  }
  return {
    chartCanRenderScale: true,
    primaryAxisLabel: 'Ripetizioni Max (rip)',
    secondaryAxisLabel: 'Ripetizioni Totali (rip)',
    pointUnitSuffix: 'rip'
  };
}

function getCategoryLabelForBucket(
  semanticStatus: PdfExerciseSemanticStatus,
  snapshot?: ResolvedExerciseSemanticSnapshot
): string {
  if (semanticStatus === 's1_resolved' && snapshot) {
    if (snapshot.isDynamicBodyweightStrength) return 'CORPO LIBERO';
    if (snapshot.metricKind === 'isometric') return 'ISOMETRIA';
    if (snapshot.metricKind === 'carry') return 'CARRY';
    if (snapshot.category) return snapshot.category.toUpperCase();
    return snapshot.metricKind === 'cardio' ? 'CARDIO' : 'VERIFICATO (S1)';
  }
  if (semanticStatus === 's1_unresolved') return 'NON RISOLTO';
  if (semanticStatus === 's3') return 'SNAPSHOT NON VALIDO';
  return 'NON VERIFICABILE (S2)';
}

function buildBucketKeyFromPresentation(params: {
  pres: HistoryVolumePresentation;
  variantId?: string;
  variantName: string;
}): {
  aggregateKey: string;
  semanticStatus: PdfExerciseSemanticStatus;
  resolvedSnapshot?: ResolvedExerciseSemanticSnapshot;
} {
  const { pres, variantId, variantName } = params;
  const ctx = pres.primaryMetricContext;

  if (ctx.status === 's1_resolved') {
    const snap = ctx.snapshot;
    const baseId = variantId || snap.resolvedVariantId || variantName;
    const bwKey = snap.isDynamicBodyweightStrength ? 'bw' : 'ext';
    const categoryKey = snap.category ?? 'none';
    return {
      aggregateKey: `s1:${baseId}:${snap.volumeSemantics}:${snap.metricKind}:${snap.defaultUnit}:${bwKey}:${categoryKey}`,
      semanticStatus: 's1_resolved',
      resolvedSnapshot: snap
    };
  }

  if (ctx.status === 's1_unresolved') {
    return {
      aggregateKey: `s1_unresolved:${variantId || variantName}`,
      semanticStatus: 's1_unresolved'
    };
  }

  if (ctx.status === 's3') {
    return {
      aggregateKey: `s3:${variantId || variantName}`,
      semanticStatus: 's3'
    };
  }

  return {
    aggregateKey: `s2:${variantId || variantName}`,
    semanticStatus: 's2'
  };
}

interface PointCandidateRecord {
  point: ExerciseHistoryPoint;
  rawLastWeight: number | null;
  lastDurationOrReps: number | null;
  hasSetRecords: boolean;
  secondaryIdentityKey: string;
  descriptor: TemporalSortableDescriptor;
}

interface InternalExerciseAccumulator {
  data: ExercisePdfData;
  resolvedSnapshot?: ResolvedExerciseSemanticSnapshot;
  hasIncompleteVolume: boolean;
  hasIncompleteMetricAmount: boolean;
  hasIncompleteReps: boolean;
  hasIncompleteWeights: boolean;
  hasVerifiedSetRecords: boolean;
  candidates: PointCandidateRecord[];
}

/**
 * Pure deterministic Snapshot-First report aggregator exported for tests and PDF rendering.
 * Never consults the current exercise catalog (`variants`) or current `userProfile` to reinterpret historical records.
 */
export function buildWorkoutPdfReportData(options: PdfExportOptions): WorkoutPdfReportData {
  const { variants, variantWeights, userProfile } = options;
  const rawInputSessions = options.sessionLogs || [];
  const exerciseTypeFilter: ExerciseTypeFilterOption = options.exerciseTypeFilter ?? 'all';
  const prsResetAt =
    typeof options.prsResetAt === 'number' &&
    Number.isFinite(options.prsResetAt) &&
    options.prsResetAt > 0
      ? options.prsResetAt
      : null;

  const effectiveWindowStartMs: number | null =
    typeof options.timeWindowStartMs === 'number' &&
    Number.isFinite(options.timeWindowStartMs) &&
    options.timeWindowStartMs > 0
      ? options.timeWindowStartMs
      : options.timeFilter && options.timeFilter !== 'all'
      ? resolveTimeWindowStartMs(options.timeFilter, options.referenceNowMs)
      : null;

  const allKnownSessionIds = new Set<string>([
    ...(options.allSessionIds ? Array.from(options.allSessionIds).filter(Boolean) : []),
    ...rawInputSessions.map(s => s.id).filter(Boolean)
  ]);

  const timeFilteredInputSessions =
    effectiveWindowStartMs === null
      ? rawInputSessions
      : rawInputSessions.filter(s =>
          isTemporalPointInTimeWindow(resolveSessionTemporalPoint(s), effectiveWindowStartMs)
        );
  const sessionLogs = sortSessionsChronoDesc(timeFilteredInputSessions);

  const includeCardioContrib =
    exerciseTypeFilter === 'all' || exerciseTypeFilter === 'cardio';
  const includeMetconContrib =
    exerciseTypeFilter === 'all' || exerciseTypeFilter === 'funzionale';

  const totalSessions = sessionLogs.length;
  const totalDurationSec = sessionLogs.reduce((acc, s) => acc + (s.durationSec || 0), 0);
  const totalActualRestSec = sessionLogs.reduce((acc, s) => acc + (s.totalActualRestSec || 0), 0);
  const totalRestPeriods = sessionLogs.reduce((acc, s) => acc + (s.restPeriods?.length || 0), 0);
  const avgRestSec = totalRestPeriods > 0 ? Math.round(totalActualRestSec / totalRestPeriods) : 0;

  let totalCardioMinutes = 0;
  let totalCardioCalories = 0;
  let totalCardioMeters = 0;
  let totalMetconRounds = 0;
  let totalMetconSessions = 0;
  let totalMetconIntervalSessions = 0;
  let totalMetconIntervalStationsCompleted = 0;
  let totalMetconIntervalStationsTotal = 0;

  sessionLogs.forEach(s => {
    const hasExecutedCardio = isExecutedCardioLog(s.cardioLog);
    const hasExecutedMetcon = isExecutedMetconLog(s.metconLog);
    const isPureCardioSession =
      (s.exerciseLogs?.length || 0) === 0 && hasExecutedCardio && !hasExecutedMetcon;

    if (includeCardioContrib && hasExecutedCardio && s.cardioLog) {
      totalCardioMinutes += s.cardioLog.durationMin || 0;
      totalCardioCalories += isPureCardioSession
        ? resolveSessionCaloriesKcal(s, variants, userProfile)
        : (s.cardioLog.caloriesKcal || 0);
      totalCardioMeters += s.cardioLog.distanceMeters || 0;
    }

    if (includeMetconContrib && hasExecutedMetcon && s.metconLog) {
      totalMetconSessions++;
      if (s.metconLog.type === 'interval') {
        totalMetconIntervalSessions++;
        const intervalMetrics = getIntervalMetconStationMetrics(s.metconLog);
        if (intervalMetrics) {
          totalMetconIntervalStationsCompleted += intervalMetrics.completedCount;
          totalMetconIntervalStationsTotal += intervalMetrics.totalCount;
        }
      } else {
        totalMetconRounds += s.metconLog.roundsCompleted || 0;
      }
    }
  });

  let totalSetsCompleted = 0;
  const allPresentations: HistoryVolumePresentation[] = [];
  const bucketMap: Record<string, InternalExerciseAccumulator> = {};
  const sessionIdsInLogs = new Set(sessionLogs.map(s => s.id).filter(Boolean));

  const appendBlockToBucket = (params: {
    pres: HistoryVolumePresentation;
    variantId: string;
    variantName: string;
    rawDate: string;
    timestampMs: number | null;
    temporalPrecision?: TemporalPrecision;
    sourceKind: TemporalSourceKind;
    sessionId?: string;
    blockIndex?: number;
    secondaryIdentityKey?: string;
    rawMaxWeight: number | null;
    rawLastWeight: number | null;
    maxDurationOrReps: number | null;
    lastDurationOrReps: number | null;
    setsCount: number;
    totalReps: number | null;
    metricAmount: number | null;
    hasSetRecords?: boolean;
  }) => {
    const {
      pres,
      variantId,
      variantName,
      rawDate,
      timestampMs,
      temporalPrecision,
      sourceKind,
      sessionId,
      blockIndex,
      secondaryIdentityKey = '',
      rawMaxWeight,
      rawLastWeight,
      maxDurationOrReps,
      lastDurationOrReps,
      setsCount,
      totalReps,
      metricAmount,
      hasSetRecords = true
    } = params;

    allPresentations.push(pres);
    totalSetsCompleted += setsCount;

    const { aggregateKey, semanticStatus, resolvedSnapshot } = buildBucketKeyFromPresentation({
      pres,
      variantId,
      variantName
    });

    if (!bucketMap[aggregateKey]) {
      const chartMeta = getChartMetaForSnapshot(semanticStatus, resolvedSnapshot);
      const isPerSide = Boolean(
        resolvedSnapshot &&
          resolvedSnapshot.volumeSemantics === 'ponderable' &&
          (resolvedSnapshot.metricKind === 'weighted_per_side' ||
            resolvedSnapshot.defaultUnit === 'kg_lato')
      );
      const isWeightedKg = Boolean(
        resolvedSnapshot &&
          resolvedSnapshot.volumeSemantics === 'ponderable' &&
          !isPerSide
      );

      bucketMap[aggregateKey] = {
        resolvedSnapshot,
        hasIncompleteVolume: false,
        hasIncompleteMetricAmount: false,
        hasIncompleteReps: false,
        hasIncompleteWeights: false,
        hasVerifiedSetRecords: false,
        candidates: [],
        data: {
          aggregateKey,
          variantId,
          variantName,
          semanticStatus,
          category: resolvedSnapshot?.category,
          categoryLabel: getCategoryLabelForBucket(semanticStatus, resolvedSnapshot),
          variantResolved: semanticStatus === 's1_resolved',
          isVerified: semanticStatus === 's1_resolved',
          defaultUnit: resolvedSnapshot?.defaultUnit,
          metricKind: resolvedSnapshot?.metricKind,
          isDynamicBodyweightStrength: Boolean(resolvedSnapshot?.isDynamicBodyweightStrength),
          isIsometric: resolvedSnapshot?.metricKind === 'isometric',
          isWeightedKg,
          isWeightedPerSide: isPerSide,
          verifiedVolumeKg: 0,
          verifiedVolumeKgPerSide: 0,
          unverifiedHistoricalVolumeUnknownUnit: 0,
          totalMetricAmount: null,
          totalSets: 0,
          totalReps: null,
          rawMaxWeight: null,
          rawLastWeight: null,
          maxDurationOrReps: null,
          lastDurationOrReps: null,
          maxValueLabel: '',
          lastValueLabel: '',
          volumeOrMetricLabel: '',
          statusLabel: pres.statusLabel,
          biometricsNote: resolvedSnapshot ? buildSnapshotBiometricsNote(resolvedSnapshot) : null,
          chartCanRenderScale: chartMeta.chartCanRenderScale,
          chartPrimaryAxisLabel: chartMeta.primaryAxisLabel,
          chartSecondaryAxisLabel: chartMeta.secondaryAxisLabel,
          chartPointUnitSuffix: chartMeta.pointUnitSuffix,
          history: []
        }
      };
    }

    const acc = bucketMap[aggregateKey];
    const item = acc.data;

    const pointBioNote = resolvedSnapshot
      ? buildSnapshotBiometricsNote(resolvedSnapshot)
      : null;

    if (item.biometricsNote !== null && pointBioNote !== item.biometricsNote) {
      item.biometricsNote = 'Profili storici multipli';
    }

    const blockVerifiedKg = pres.verifiedVolumeKg ?? 0;
    const blockVerifiedPerSide = pres.verifiedVolumeKgPerSide ?? 0;
    const blockUnverifiedUnknown = pres.unverifiedHistoricalVolumeUnknownUnit ?? 0;
    const isS1PonderableIncomplete =
      semanticStatus === 's1_resolved' &&
      resolvedSnapshot?.volumeSemantics === 'ponderable' &&
      (resolvedSnapshot.hasIncompleteVolumeData === true ||
        resolvedSnapshot.recordedVolumeKg === null ||
        (item.isWeightedKg && pres.verifiedVolumeKg === null) ||
        (item.isWeightedPerSide && pres.verifiedVolumeKgPerSide === null));

    if (isS1PonderableIncomplete) {
      acc.hasIncompleteVolume = true;
      item.hasIncompleteVolumeData = true;
      item.verifiedVolumeKg = 0;
      item.verifiedVolumeKgPerSide = 0;
    } else if (!acc.hasIncompleteVolume) {
      item.verifiedVolumeKg = Math.round((item.verifiedVolumeKg + blockVerifiedKg) * 10) / 10;
      item.verifiedVolumeKgPerSide =
        Math.round((item.verifiedVolumeKgPerSide + blockVerifiedPerSide) * 10) / 10;
    }
    item.unverifiedHistoricalVolumeUnknownUnit =
      Math.round(
        (item.unverifiedHistoricalVolumeUnknownUnit + blockUnverifiedUnknown) * 10
      ) / 10;

    if (
      resolvedSnapshot &&
      (resolvedSnapshot.defaultUnit === 'calorie' || resolvedSnapshot.defaultUnit === 'metri')
    ) {
      if (metricAmount !== null && !acc.hasIncompleteMetricAmount) {
        item.totalMetricAmount = (item.totalMetricAmount ?? 0) + metricAmount;
      } else {
        acc.hasIncompleteMetricAmount = true;
        item.totalMetricAmount = null;
      }
    }
    item.totalSets += setsCount;
    if (hasSetRecords) {
      if (totalReps !== null && maxDurationOrReps !== null && !acc.hasIncompleteReps) {
        item.totalReps = (item.totalReps ?? 0) + totalReps;
        item.maxDurationOrReps =
          item.maxDurationOrReps === null
            ? maxDurationOrReps
            : Math.max(item.maxDurationOrReps, maxDurationOrReps);
      } else {
        acc.hasIncompleteReps = true;
        item.totalReps = null;
        item.maxDurationOrReps = null;
      }
      const prevVerifiedMaxWeight = acc.hasVerifiedSetRecords ? item.rawMaxWeight : null;
      acc.hasVerifiedSetRecords = true;
      if (rawMaxWeight !== null && !acc.hasIncompleteWeights) {
        item.rawMaxWeight =
          prevVerifiedMaxWeight === null
            ? rawMaxWeight
            : Math.max(prevVerifiedMaxWeight, rawMaxWeight);
      } else {
        acc.hasIncompleteWeights = true;
        item.rawMaxWeight = null;
      }
    } else if (!acc.hasVerifiedSetRecords && rawMaxWeight !== null && !acc.hasIncompleteWeights) {
      item.rawMaxWeight =
        item.rawMaxWeight === null ? rawMaxWeight : Math.max(item.rawMaxWeight, rawMaxWeight);
    }

    if (
      semanticStatus === 's2' &&
      pres.kind === 's2_unverified_volume' &&
      pres.statusLabel
    ) {
      item.statusLabel = pres.statusLabel;
    } else if (item.statusLabel === null && pres.statusLabel) {
      item.statusLabel = pres.statusLabel;
    }

    const primaryLabel = formatPrimaryValueFromPresentation({
      pres,
      rawWeight: rawMaxWeight,
      durationOrReps: maxDurationOrReps
    });

    const secondaryLabel = formatVolumeOrMetricLabel({
      semanticStatus,
      snapshot: resolvedSnapshot,
      verifiedVolumeKg: pres.verifiedVolumeKg,
      verifiedVolumeKgPerSide: pres.verifiedVolumeKgPerSide,
      unverifiedHistoricalVolumeUnknownUnit: blockUnverifiedUnknown,
      totalMetricAmount: metricAmount,
      totalReps,
      totalSets: setsCount
    });

    let primaryChartValue = 0;
    let secondaryChartValue = 0;
    if (semanticStatus === 's1_resolved' && resolvedSnapshot) {
      if (resolvedSnapshot.metricKind === 'isometric') {
        primaryChartValue = maxDurationOrReps ?? 0;
        secondaryChartValue = totalReps ?? 0;
      } else if (
        resolvedSnapshot.defaultUnit === 'calorie' ||
        resolvedSnapshot.defaultUnit === 'metri'
      ) {
        primaryChartValue = rawMaxWeight ?? 0;
        secondaryChartValue = metricAmount ?? 0;
      } else if (resolvedSnapshot.metricKind === 'carry') {
        primaryChartValue = rawMaxWeight ?? 0;
        secondaryChartValue = totalReps ?? 0;
      } else if (resolvedSnapshot.volumeSemantics === 'ponderable') {
        primaryChartValue = rawMaxWeight ?? 0;
        secondaryChartValue =
          resolvedSnapshot.hasIncompleteVolumeData === true ||
          resolvedSnapshot.recordedVolumeKg === null ||
          !Number.isFinite(resolvedSnapshot.recordedVolumeKg)
            ? 0
            : resolvedSnapshot.recordedVolumeKg;
      } else {
        primaryChartValue = maxDurationOrReps ?? 0;
        secondaryChartValue = totalReps ?? 0;
      }
    }

    const normalizedDate =
      typeof rawDate === 'string' && rawDate.trim().length > 0
        ? rawDate
        : timestampMs !== null
        ? new Date(timestampMs).toISOString()
        : '';

    const point: ExerciseHistoryPoint = {
      date: normalizedDate,
      timestampMs,
      ...(temporalPrecision ? { temporalPrecision } : {}),
      dateLabel: formatDateLabelSafe(normalizedDate, timestampMs),
      sourceKind,
      ...(sessionId ? { sessionId } : {}),
      ...(typeof blockIndex === 'number' ? { blockIndex } : {}),
      semanticStatus,
      primaryChartValue,
      secondaryChartValue,
      rawMaxWeight,
      maxDurationOrReps,
      verifiedVolumeKg: pres.verifiedVolumeKg,
      verifiedVolumeKgPerSide: pres.verifiedVolumeKgPerSide,
      unverifiedHistoricalVolumeUnknownUnit: pres.unverifiedHistoricalVolumeUnknownUnit,
      metricAmount,
      setsCount,
      totalReps,
      primaryLabel,
      secondaryLabel,
      statusLabel: pres.statusLabel,
      biometricsNote: pointBioNote
    };

    const descriptor: TemporalSortableDescriptor = {
      ...buildPointTemporalDescriptor(point, secondaryIdentityKey),
      contentTieKey: `${rawMaxWeight ?? 'null'}|${rawLastWeight ?? 'null'}|${maxDurationOrReps ?? 'null'}|${lastDurationOrReps ?? 'null'}|${setsCount}|${totalReps ?? 'null'}|${pres.verifiedVolumeKg ?? 'null'}|${pres.verifiedVolumeKgPerSide ?? 'null'}|${pres.unverifiedHistoricalVolumeUnknownUnit ?? 'null'}`
    };

    acc.candidates.push({
      point,
      rawLastWeight,
      lastDurationOrReps,
      hasSetRecords,
      secondaryIdentityKey,
      descriptor
    });
  };

  sessionLogs.forEach(session => {
    const attributedS2VariantIds = new Set<string>();
    const sessionTemporal = resolveSessionTemporalPoint(session);
    const sessionTs = sessionTemporal.timestampMs;
    const sessionSecondaryIdentity = `${session.routineId || ''}|${session.routineTitle || ''}`;

    (session.exerciseLogs || []).forEach((ex, blockIndex) => {
      const completedSets = (ex.sets || []).filter(s => s.completed === true);
      if (completedSets.length === 0) return;
      if (!matchesExerciseTypeFilterSnapshotOnly(ex, exerciseTypeFilter)) return;

      const pres = resolveSingleBlockVolumePresentation(
        session,
        ex,
        variantWeights,
        attributedS2VariantIds
      );

      const blockState = classifyExerciseBlockSemantics(ex);
      const snap = blockState.status === 's1_resolved' ? blockState.snapshot : undefined;

      const weightValues = completedSets.map(s => toFiniteNumber(s.actualWeight));
      const repValues = completedSets.map(s => toFiniteNumber(s.actualReps));
      const hasMissingWeight = weightValues.some(v => v === null);
      const hasMissingReps = repValues.some(v => v === null);

      const rawMaxWeight = !hasMissingWeight
        ? Math.max(...(weightValues as number[]))
        : null;
      const rawLastWeight = toFiniteNumber(
        completedSets[completedSets.length - 1]?.actualWeight
      );
      const maxDurationOrReps = !hasMissingReps
        ? Math.max(...(repValues as number[]))
        : null;
      const lastDurationOrReps = toFiniteNumber(
        completedSets[completedSets.length - 1]?.actualReps
      );
      const totalReps = !hasMissingReps
        ? (repValues as number[]).reduce((sum, val) => sum + val, 0)
        : null;

      let metricAmount: number | null = null;
      if (snap && (snap.defaultUnit === 'calorie' || snap.defaultUnit === 'metri')) {
        let sum = 0;
        let hasIncompletePair = false;
        completedSets.forEach(s => {
          const w = toFiniteNumber(s.actualWeight);
          const r = toFiniteNumber(s.actualReps);
          if (w !== null && r !== null) {
            sum += w * r;
          } else {
            hasIncompletePair = true;
          }
        });
        metricAmount = hasIncompletePair ? null : sum;
      }

      appendBlockToBucket({
        pres,
        variantId: ex.variantId,
        variantName: ex.variantName,
        rawDate: session.date,
        timestampMs: sessionTs,
        temporalPrecision: sessionTemporal.precision,
        sourceKind: 'session',
        sessionId: session.id,
        blockIndex,
        secondaryIdentityKey: sessionSecondaryIdentity,
        rawMaxWeight,
        rawLastWeight,
        maxDurationOrReps,
        lastDurationOrReps,
        setsCount: completedSets.length,
        totalReps,
        metricAmount,
        hasSetRecords: true
      });
    });
  });

  // Include manual / orphan variantWeights entries not already covered by sessionLogs (strictly Snapshot-First + F1 time window)
  Object.values(variantWeights || {}).forEach(vw => {
    (vw.history || []).forEach(h => {
      if (
        h.source === 'session' &&
        h.sessionId &&
        (sessionIdsInLogs.has(h.sessionId) || allKnownSessionIds.has(h.sessionId))
      ) {
        return;
      }

      const entryTemporal = resolveHistoryEntryTemporalPoint(h);
      const entryTs = entryTemporal.timestampMs;

      if (prsResetAt !== null) {
        if (entryTs === null || entryTs < prsResetAt) {
          return;
        }
      }

      if (!isTemporalPointInTimeWindow(entryTemporal, effectiveWindowStartMs)) {
        return;
      }

      const rawSets = Array.isArray(h.sets) ? h.sets : [];
      const hasRawSetEntries = rawSets.length > 0;
      const validSets = rawSets.filter(s => s.completed === true);
      const hasSets = validSets.length > 0;
      const hasPositiveVolume =
        typeof h.volumeKg === 'number' && Number.isFinite(h.volumeKg) && h.volumeKg > 0;
      if (!hasSets && (hasRawSetEntries || !hasPositiveVolume)) {
        return;
      }

      const pres = resolveHistoryEntryVolumePresentation({
        entry: h,
        variantId: vw.variantId,
        sessionLogs
      });

      const ctx = pres.primaryMetricContext;
      if (exerciseTypeFilter !== 'all') {
        if (ctx.status !== 's1_resolved') {
          return;
        }
        const matchesCategory =
          exerciseTypeFilter === 'corpo_libero'
            ? ctx.snapshot.isDynamicBodyweightStrength
            : ctx.snapshot.category === exerciseTypeFilter;
        if (!matchesCategory) {
          return;
        }
      }

      const snap = ctx.status === 's1_resolved' ? ctx.snapshot : undefined;

      const weightValues = validSets.map(s => toFiniteNumber(s.weight));
      const repValues = validSets.map(s => toFiniteNumber(s.reps));
      const hasMissingWeight = hasSets ? weightValues.some(v => v === null) : false;
      const hasMissingReps = hasSets ? repValues.some(v => v === null) : true;
      const fallbackWeight = toFiniteNumber(h.maxWeight);

      const rawMaxWeight = hasSets
        ? !hasMissingWeight
          ? Math.max(...(weightValues as number[]))
          : null
        : fallbackWeight;
      const rawLastWeight = hasSets
        ? toFiniteNumber(validSets[validSets.length - 1]?.weight)
        : fallbackWeight;
      const maxDurationOrReps =
        hasSets && !hasMissingReps ? Math.max(...(repValues as number[])) : null;
      const lastDurationOrReps = hasSets
        ? toFiniteNumber(validSets[validSets.length - 1]?.reps)
        : null;
      const totalReps =
        hasSets && !hasMissingReps
          ? (repValues as number[]).reduce((acc, val) => acc + val, 0)
          : null;

      let metricAmount: number | null = null;
      if (snap && (snap.defaultUnit === 'calorie' || snap.defaultUnit === 'metri') && hasSets) {
        let sum = 0;
        let hasIncompletePair = false;
        validSets.forEach(s => {
          const w = toFiniteNumber(s.weight);
          const r = toFiniteNumber(s.reps);
          if (w !== null && r !== null) {
            sum += w * r;
          } else {
            hasIncompletePair = true;
          }
        });
        metricAmount = hasIncompletePair ? null : sum;
      }

      const sourceKind: TemporalSourceKind =
        h.source === 'manual' ? 'manual' : h.source === 'session' ? 'session' : 'legacy';

      appendBlockToBucket({
        pres,
        variantId: vw.variantId,
        variantName: vw.variantName,
        rawDate: h.date,
        timestampMs: entryTs,
        temporalPrecision: entryTemporal.precision,
        sourceKind,
        sessionId: h.sessionId,
        secondaryIdentityKey: `${vw.variantId || ''}|${vw.variantName || ''}`,
        rawMaxWeight,
        rawLastWeight,
        maxDurationOrReps,
        lastDurationOrReps,
        setsCount: validSets.length,
        totalReps,
        metricAmount,
        hasSetRecords: hasSets
      });
    });
  });

  const volumeSummary = summarizeHistoryVolumeSemantics(allPresentations);
  const hasIncompletePonderableData = allPresentations.some(
    p =>
      p.kind === 's1_ponderable' &&
      (p.statusLabel === 'Dati set incompleti' ||
        p.statusLabel === 'Volume parzialmente incompleto — dati set mancanti')
  );

  const exercises = Object.values(bucketMap)
    .map(({ data: item, resolvedSnapshot, hasIncompleteVolume, candidates }) => {
      // Sort history canonically ascending (oldest -> newest) using full timestampMs + deterministic tie-breaker
      const sortedAscCandidates = [...candidates].sort((a, b) =>
        compareTemporalRecordsAsc(a.descriptor, b.descriptor)
      );
      item.history = sortedAscCandidates.map(c => c.point);

      // Determine rawLastWeight & lastDurationOrReps using the canonical partial-order recency resolver:
      // - technical tie-breakers (sourceKind, sessionId, rawDate, ASCII keys) NEVER prove recency;
      // - discordant non-orderable ties (same timestamp, date-only same day, or untimed discordant) yield 'ambiguous';
      // - concordant non-orderable timed ties yield 'shared_value' (common metric shown without claiming individual recency).
      const setBackedCandidates = candidates.filter(c => c.hasSetRecords);
      const metricPool =
        setBackedCandidates.length > 0
          ? setBackedCandidates
          : candidates.filter(c => c.rawLastWeight !== null);

      const recencyResolution = resolveLatestTemporalCandidate(metricPool, {
        getDescriptor: c => c.descriptor,
        areValuesConcordant: (a, b) =>
          a.rawLastWeight === b.rawLastWeight && a.lastDurationOrReps === b.lastDurationOrReps
      });

      if (recencyResolution.status === 'ambiguous') {
        item.rawLastWeight = null;
        item.lastDurationOrReps = null;
        item.latestMetricRecency = 'ambiguous';
      } else if (
        recencyResolution.status !== 'empty' &&
        recencyResolution.winner !== null
      ) {
        item.rawLastWeight = recencyResolution.winner.rawLastWeight;
        item.lastDurationOrReps = recencyResolution.winner.lastDurationOrReps;
        item.latestMetricRecency = recencyResolution.status;
      }
      const isUntimedAmbiguous =
        recencyResolution.status === 'ambiguous' && recencyResolution.isUntimed;

      const dummyPres: HistoryVolumePresentation = {
        snapshotStatus:
          item.semanticStatus === 's2'
            ? 's2'
            : item.semanticStatus === 's3'
            ? 's3'
            : 's1',
        kind:
          item.semanticStatus === 's2'
            ? item.unverifiedHistoricalVolumeUnknownUnit > 0
              ? 's2_unverified_volume'
              : 's2_unverified_missing'
            : item.semanticStatus === 's3'
            ? 's3_invalid'
            : item.semanticStatus === 's1_unresolved'
            ? 's1_unresolved'
            : resolvedSnapshot?.volumeSemantics === 'ponderable'
            ? 's1_ponderable'
            : 's1_non_ponderable',
        tone: item.isVerified && !hasIncompleteVolume ? 'verified' : 'caution',
        primaryMetricContext:
          item.semanticStatus === 's1_resolved' && resolvedSnapshot
            ? { status: 's1_resolved', snapshot: resolvedSnapshot }
            : item.semanticStatus === 's1_unresolved'
            ? {
                status: 's1_unresolved',
                snapshot: {
                  formulaVersion: 1,
                  variantResolved: false,
                  volumeSemantics: 'unresolved',
                  is1RmEligible: false,
                  isProgressionEligible: false,
                  isWeightedVolumeEligible: false,
                  isDynamicBodyweightStrength: false,
                  recordedVolumeKg: 0
                }
              }
            : item.semanticStatus === 's3'
            ? { status: 's3' }
            : {
                status: 's2',
                hasRecoverableHistoricalData:
                  item.unverifiedHistoricalVolumeUnknownUnit > 0 || item.totalSets > 0
              },
        verifiedVolumeKg: item.isWeightedKg && !hasIncompleteVolume ? item.verifiedVolumeKg : null,
        verifiedVolumeKgPerSide:
          item.isWeightedPerSide && !hasIncompleteVolume ? item.verifiedVolumeKgPerSide : null,
        unverifiedHistoricalVolumeUnknownUnit:
          item.semanticStatus === 's2' && item.unverifiedHistoricalVolumeUnknownUnit > 0
            ? item.unverifiedHistoricalVolumeUnknownUnit
            : null,
        valueText: '',
        compactText: '',
        statusLabel: hasIncompleteVolume ? 'Dati set incompleti' : item.statusLabel,
        biometricsNote: item.biometricsNote,
        mixedBlocksNote: null,
        ariaLabel: '',
        resolvedSnapshot: resolvedSnapshot || null
      };

      item.maxValueLabel = formatPrimaryValueFromPresentation({
        pres: dummyPres,
        rawWeight: item.rawMaxWeight,
        durationOrReps: item.maxDurationOrReps
      });

      item.lastValueLabel =
        item.latestMetricRecency === 'ambiguous'
          ? isUntimedAmbiguous
            ? 'Non determinabile'
            : 'Pari data'
          : formatPrimaryValueFromPresentation({
              pres: dummyPres,
              rawWeight: item.rawLastWeight,
              durationOrReps: item.lastDurationOrReps
            });

      item.volumeOrMetricLabel = formatVolumeOrMetricLabel({
        semanticStatus: item.semanticStatus,
        snapshot: resolvedSnapshot,
        verifiedVolumeKg: hasIncompleteVolume ? null : item.verifiedVolumeKg,
        verifiedVolumeKgPerSide: hasIncompleteVolume ? null : item.verifiedVolumeKgPerSide,
        unverifiedHistoricalVolumeUnknownUnit: item.unverifiedHistoricalVolumeUnknownUnit,
        totalMetricAmount: item.totalMetricAmount,
        totalReps: item.totalReps,
        totalSets: item.totalSets
      });

      return item;
    })
    .sort((a, b) => {
      const aPrimaryVol = a.verifiedVolumeKg + a.verifiedVolumeKgPerSide;
      const bPrimaryVol = b.verifiedVolumeKg + b.verifiedVolumeKgPerSide;
      if (b.verifiedVolumeKg !== a.verifiedVolumeKg) {
        return b.verifiedVolumeKg - a.verifiedVolumeKg;
      }
      if (bPrimaryVol !== aPrimaryVol) {
        return bPrimaryVol - aPrimaryVol;
      }
      if (b.isVerified !== a.isVerified) {
        return Number(b.isVerified) - Number(a.isVerified);
      }
      if (Boolean(a.hasIncompleteVolumeData) !== Boolean(b.hasIncompleteVolumeData)) {
        return Number(Boolean(a.hasIncompleteVolumeData)) - Number(Boolean(b.hasIncompleteVolumeData));
      }
      return b.totalSets - a.totalSets;
    });

  const hrSessions = sessionLogs
    .map(s => getRealHeartRateSessionMetrics(s.heartRateData))
    .filter((m): m is NonNullable<typeof m> => m !== null && m.avgBpm > 0);
  const avgBpmOverall =
    hrSessions.length > 0
      ? Math.round(hrSessions.reduce((sum: number, m) => sum + m.avgBpm, 0) / hrSessions.length)
      : 0;

  return {
    totalSessions,
    totalDurationSec,
    totalActualRestSec,
    totalRestPeriods,
    avgRestSec,
    totalCardioMinutes,
    totalCardioCalories,
    totalCardioMeters,
    totalMetconRounds,
    totalMetconSessions,
    totalMetconIntervalSessions,
    totalMetconIntervalStationsCompleted,
    totalMetconIntervalStationsTotal,
    verifiedVolumeKg: volumeSummary.verifiedVolumeKg,
    verifiedVolumeKgPerSide: volumeSummary.verifiedVolumeKgPerSide,
    unverifiedHistoricalVolumeUnknownUnit:
      volumeSummary.unverifiedHistoricalVolumeUnknownUnit,
    volumeSummary,
    hasIncompletePonderableData,
    totalSetsCompleted,
    hrSessionsCount: hrSessions.length,
    avgBpmOverall,
    exercises
  };
}

/**
 * Draws an evolution chart on an offscreen HTML5 canvas and returns it as a PNG data URL.
 * Never fabricates numeric unit scales for unverified S2/S3/unresolved buckets.
 */
function renderEvolutionChartToDataUrl(
  exercise: ExercisePdfData,
  width = 900,
  height = 360
): string {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  // Background
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, width, height);

  if (!exercise.chartCanRenderScale) {
    ctx.fillStyle = '#f59e0b';
    ctx.font = 'bold 16px sans-serif';
    ctx.textAlign = 'center';
    const noticeText =
      exercise.semanticStatus === 's3'
        ? 'Snapshot semantico non valido (S3) — scala grafico unità non disponibile'
        : exercise.semanticStatus === 's1_unresolved'
        ? 'Variante non risolta — nessuna unità attribuita per il grafico'
        : 'Storico privo di snapshot (S2) — unità sconosciuta, valori grezzi conservati sotto';
    ctx.fillText(noticeText, width / 2, height / 2);
    return canvas.toDataURL('image/png');
  }

  const paddingLeft = 70;
  const paddingRight = 80;
  const paddingTop = 50;
  const paddingBottom = 60;
  const chartW = width - paddingLeft - paddingRight;
  const chartH = height - paddingTop - paddingBottom;

  ctx.fillStyle = '#1e293b';
  ctx.beginPath();
  ctx.roundRect(paddingLeft, paddingTop, chartW, chartH, 12);
  ctx.fill();
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  const points = getSortedChartHistoryPoints(exercise.history);

  if (points.length === 0) {
    ctx.fillStyle = '#94a3b8';
    ctx.font = '16px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(
      exercise.history.length > 0
        ? 'Nessuna seduta datata disponibile per la curva temporale'
        : 'Nessuna cronologia registrata per questo esercizio',
      width / 2,
      height / 2
    );
    return canvas.toDataURL('image/png');
  }

  const unitSuffix = exercise.chartPointUnitSuffix;
  const maxPrimary = Math.max(10, ...points.map(p => p.primaryChartValue));
  const maxSecondary = Math.max(20, ...points.map(p => p.secondaryChartValue));

  const primaryCeil = Math.ceil((maxPrimary * 1.15) / 5) * 5;
  const secondaryCeil = Math.ceil((maxSecondary * 1.15) / 10) * 10;

  const gridLines = 4;
  ctx.textAlign = 'right';
  ctx.font = '11px monospace';
  ctx.lineWidth = 1;

  for (let i = 0; i <= gridLines; i++) {
    const y = paddingTop + (chartH / gridLines) * i;
    ctx.strokeStyle = '#334155';
    ctx.beginPath();
    ctx.moveTo(paddingLeft, y);
    ctx.lineTo(paddingLeft + chartW, y);
    ctx.stroke();

    const pVal = Math.round(primaryCeil * (1 - i / gridLines));
    ctx.fillStyle = '#10b981';
    ctx.fillText(`${pVal} ${unitSuffix}`, paddingLeft - 10, y + 4);

    const sVal = Math.round(secondaryCeil * (1 - i / gridLines));
    ctx.fillStyle = '#f59e0b';
    ctx.textAlign = 'left';
    ctx.fillText(`${sVal.toLocaleString()} ${unitSuffix}`, paddingLeft + chartW + 10, y + 4);
    ctx.textAlign = 'right';
  }

  const coords = points.map((p, idx) => {
    const x =
      points.length === 1
        ? paddingLeft + chartW / 2
        : paddingLeft + (chartW / (points.length - 1)) * idx;
    const yPrimary = paddingTop + chartH - (p.primaryChartValue / primaryCeil) * chartH;
    const ySecondary = paddingTop + chartH - (p.secondaryChartValue / secondaryCeil) * chartH;
    return { x, yPrimary, ySecondary, p };
  });

  if (coords.length > 1) {
    ctx.save();
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 2.5;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    coords.forEach((c, idx) => {
      if (idx === 0) ctx.moveTo(c.x, c.ySecondary);
      else ctx.lineTo(c.x, c.ySecondary);
    });
    ctx.stroke();
    ctx.restore();
  }

  coords.forEach(c => {
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(c.x - 4, c.ySecondary - 4, 8, 8);
    ctx.fillStyle = '#fde68a';
    ctx.font = 'bold 10px monospace';
    ctx.textAlign = 'center';
    const secondaryChartText =
      c.p.secondaryLabel === '—' ? '—' : `${c.p.secondaryChartValue} ${unitSuffix}`;
    ctx.fillText(
      secondaryChartText,
      c.x,
      Math.min(paddingTop + chartH - 8, c.ySecondary + 15)
    );
  });

  if (coords.length > 1) {
    ctx.save();
    ctx.strokeStyle = '#10b981';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    coords.forEach((c, idx) => {
      if (idx === 0) ctx.moveTo(c.x, c.yPrimary);
      else ctx.lineTo(c.x, c.yPrimary);
    });
    ctx.stroke();
    ctx.restore();
  }

  coords.forEach(c => {
    ctx.fillStyle = '#10b981';
    ctx.beginPath();
    ctx.arc(c.x, c.yPrimary, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#064e3b';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = '#6ee7b7';
    ctx.font = 'bold 11px monospace';
    ctx.textAlign = 'center';
    const primaryChartText =
      c.p.primaryLabel === '—' ? '—' : `${c.p.primaryChartValue} ${unitSuffix}`;
    ctx.fillText(
      primaryChartText,
      c.x,
      Math.max(paddingTop + 14, c.yPrimary - 10)
    );

    ctx.fillStyle = '#94a3b8';
    ctx.font = '10px monospace';
    ctx.fillText(c.p.dateLabel, c.x, paddingTop + chartH + 20);
  });

  // Legend at top (semantic labels)
  ctx.textAlign = 'left';
  ctx.font = 'bold 12px sans-serif';

  ctx.fillStyle = '#10b981';
  ctx.beginPath();
  ctx.arc(paddingLeft + 10, paddingTop - 20, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#e2e8f0';
  ctx.fillText(exercise.chartPrimaryAxisLabel, paddingLeft + 22, paddingTop - 16);

  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(paddingLeft + 220, paddingTop - 25, 9, 9);
  ctx.fillStyle = '#e2e8f0';
  ctx.fillText(exercise.chartSecondaryAxisLabel, paddingLeft + 236, paddingTop - 16);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#64748b';
  ctx.font = 'bold 12px sans-serif';
  ctx.fillText(`${points.length} sedute registrate`, width - paddingRight, paddingTop - 16);

  return canvas.toDataURL('image/png');
}

/**
 * Main export function: creates a styled multi-page PDF with separated semantic totals,
 * exercise summary table, and snapshot-first evolution cards.
 */
export async function generateWorkoutStatisticsPdf(options: PdfExportOptions): Promise<void> {
  const { timeFilterLabel, exerciseTypeFilterLabel } = options;
  const report = buildWorkoutPdfReportData(options);

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4'
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 14;
  const contentWidth = pageWidth - margin * 2;

  const nowIso = new Date().toLocaleDateString('it-IT', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });

  const addFooter = (pageNum: number, totalPagesPlaceholder: string) => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(148, 163, 184);
    doc.text(
      `IronTrack Gym Tracker • Generato il ${nowIso} • Pagina ${pageNum} di ${totalPagesPlaceholder}`,
      margin,
      pageHeight - 8
    );
  };

  // ==========================================
  // PAGE 1: HEADER & KEY PERFORMANCE INDICATORS
  // ==========================================
  doc.setFillColor(15, 23, 42);
  doc.roundedRect(margin, margin, contentWidth, 34, 4, 4, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.setTextColor(16, 185, 129);
  doc.text('IRONTRACK', margin + 6, margin + 11);

  doc.setFontSize(9);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(255, 255, 255);
  doc.text('• SCHEDA SUPER SERIE & ANALISI STATISTICA', margin + 50, margin + 11);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(203, 213, 225);
  doc.text(
    'Report storico snapshot-first: volumi verificati separati per unità, metcon e cardio',
    margin + 6,
    margin + 20
  );

  doc.setFontSize(8);
  doc.setTextColor(148, 163, 184);
  doc.text(
    `Periodo: ${timeFilterLabel}  |  Tipologia: ${exerciseTypeFilterLabel}  |  Data report: ${nowIso}`,
    margin + 6,
    margin + 28
  );

  let curY = margin + 40;
  const cardW = (contentWidth - 8) / 3;
  const cardH = 22;

  const hasWeightedKgBlocks = report.exercises.some(e => e.isWeightedKg);
  const hasWeightedPerSideBlocks = report.exercises.some(e => e.isWeightedPerSide);
  const hasIncompleteWeightedKg = report.exercises.some(
    e => e.isWeightedKg && e.hasIncompleteVolumeData
  );
  const hasIncompleteWeightedPerSide = report.exercises.some(
    e => e.isWeightedPerSide && e.hasIncompleteVolumeData
  );

  const isMainKgIncompleteOnly =
    report.verifiedVolumeKg === 0 && hasIncompleteWeightedKg;
  const isPerSideIncompleteOnly =
    report.verifiedVolumeKgPerSide === 0 && hasIncompleteWeightedPerSide;
  const isPerSideOnlyIncomplete =
    !hasWeightedKgBlocks && report.verifiedVolumeKg === 0 && isPerSideIncompleteOnly;
  const hideMainVolumeAsIncomplete =
    isMainKgIncompleteOnly || isPerSideOnlyIncomplete;

  const volumeKpiSub = hideMainVolumeAsIncomplete
    ? report.verifiedVolumeKgPerSide > 0
      ? `Kg incompleti · ${report.verifiedVolumeKgPerSide.toLocaleString()} kg/lato`
      : 'Dati set incompleti'
    : isPerSideIncompleteOnly
    ? 'Per lato: dati set incompleti'
    : report.verifiedVolumeKgPerSide > 0
    ? `Per lato: ${report.verifiedVolumeKgPerSide.toLocaleString()} kg/lato`
    : hasWeightedPerSideBlocks
    ? 'Per lato: 0 kg/lato'
    : report.unverifiedHistoricalVolumeUnknownUnit > 0
    ? `Non verif.: ~${report.unverifiedHistoricalVolumeUnknownUnit.toLocaleString()}`
    : hasIncompleteWeightedKg ||
      hasIncompleteWeightedPerSide ||
      report.hasIncompletePonderableData
    ? 'Alcuni set incompleti esclusi'
    : 'Solo snapshot S1 verificati';

  const kpis = [
    {
      title: 'VOLUME VERIFICATO (S1)',
      val: hideMainVolumeAsIncomplete ? '—' : `${report.verifiedVolumeKg.toLocaleString()} kg`,
      sub: volumeKpiSub,
      color: hideMainVolumeAsIncomplete ? [245, 158, 11] : [16, 185, 129]
    },
    {
      title: 'SEDUTE & FREQUENZA',
      val: `${report.totalSessions} sedute`,
      sub: `${report.totalSetsCompleted} serie completate`,
      color: [255, 255, 255]
    },
    {
      title: 'TEMPO IN PALESTRA',
      val: `${Math.floor(report.totalDurationSec / 3600)}h ${Math.floor(
        (report.totalDurationSec % 3600) / 60
      )}m`,
      sub: `Media: ${
        report.totalSessions > 0
          ? Math.round(report.totalDurationSec / report.totalSessions / 60)
          : 0
      } min/seduta`,
      color: [255, 255, 255]
    },
    {
      title: 'MONITORAGGIO RIPOSO REALE',
      val: `${Math.floor(report.totalActualRestSec / 60)}m ${report.totalActualRestSec % 60}s`,
      sub: `Media pausa: ${report.avgRestSec}s (${report.totalRestPeriods} pause)`,
      color: [16, 185, 129]
    },
    {
      title:
        report.avgBpmOverall > 0
          ? 'CARDIO & FASCIA CARDIACA'
          : 'CARDIO (BIKE, SKI, ROW, TAPIS)',
      val:
        report.avgBpmOverall > 0
          ? `Media ${report.avgBpmOverall} BPM`
          : `${report.totalCardioCalories.toLocaleString()} kcal`,
      sub:
        report.avgBpmOverall > 0
          ? `${report.totalCardioCalories} kcal • ${report.totalCardioMinutes}m • ${report.hrSessionsCount} sedute HR`
          : `${report.totalCardioMinutes} min • ${(report.totalCardioMeters / 1000).toFixed(1)} km`,
      color: report.avgBpmOverall > 0 ? [244, 63, 94] : [6, 182, 212]
    },
    {
      title:
        report.totalMetconIntervalSessions > 0 &&
        report.totalMetconIntervalSessions === report.totalMetconSessions
          ? 'CIRCUITI METCON (INTERVAL)'
          : report.totalMetconIntervalSessions > 0
            ? 'CIRCUITI METCON & INTERVAL'
            : 'CIRCUITI METCON (AMRAP/EMOM)',
      val:
        report.totalMetconIntervalSessions === 0
          ? `${report.totalMetconRounds} round`
          : report.totalMetconIntervalSessions === report.totalMetconSessions
            ? report.totalMetconIntervalStationsTotal > 0
              ? `${report.totalMetconIntervalStationsCompleted}/${report.totalMetconIntervalStationsTotal} stazioni`
              : `${report.totalMetconIntervalSessions} sessioni`
            : `${report.totalMetconRounds} round • ${report.totalMetconIntervalStationsCompleted}/${report.totalMetconIntervalStationsTotal} staz.`,
      sub: `${report.totalMetconSessions} circuiti eseguiti`,
      color: [249, 115, 22]
    }
  ];

  kpis.forEach((kpi, idx) => {
    const col = idx % 3;
    const row = Math.floor(idx / 3);
    const x = margin + col * (cardW + 4);
    const y = curY + row * (cardH + 3);

    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(x, y, cardW, cardH, 3, 3, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    doc.setTextColor(100, 116, 139);
    doc.text(kpi.title, x + 3.5, y + 5.5);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(kpi.color[0], kpi.color[1], kpi.color[2]);
    doc.text(kpi.val, x + 3.5, y + 13);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(71, 85, 105);
    doc.text(kpi.sub, x + 3.5, y + 18.5);
  });

  curY += cardH * 2 + 8;

  const hasSecondarySemanticSummary =
    hasWeightedPerSideBlocks ||
    report.verifiedVolumeKgPerSide > 0 ||
    hasIncompleteWeightedKg ||
    hasIncompleteWeightedPerSide ||
    report.unverifiedHistoricalVolumeUnknownUnit > 0 ||
    report.volumeSummary.s3InvalidCount > 0 ||
    report.volumeSummary.s1UnresolvedCount > 0;

  if (hasSecondarySemanticSummary) {
    const breakdownParts: string[] = [];
    if (isMainKgIncompleteOnly) {
      breakdownParts.push('Volume verificato: — (dati set incompleti)');
    } else if (!isPerSideOnlyIncomplete) {
      breakdownParts.push(`Volume verificato: ${report.verifiedVolumeKg.toLocaleString()} kg`);
    }
    if (isPerSideIncompleteOnly) {
      breakdownParts.push('Volume verificato per lato: — (dati set incompleti)');
    } else if (hasWeightedPerSideBlocks || report.verifiedVolumeKgPerSide > 0) {
      breakdownParts.push(
        `Volume verificato per lato: ${report.verifiedVolumeKgPerSide.toLocaleString()} kg/lato`
      );
    }
    if (report.unverifiedHistoricalVolumeUnknownUnit > 0) {
      breakdownParts.push(
        `Volume storico non verificato — unità sconosciuta: ~${report.unverifiedHistoricalVolumeUnknownUnit.toLocaleString()}`
      );
    }
    if (report.volumeSummary.s3InvalidCount > 0) {
      breakdownParts.push(`Snapshot non validi (S3): ${report.volumeSummary.s3InvalidCount}`);
    }
    if (report.volumeSummary.s1UnresolvedCount > 0) {
      breakdownParts.push(`Varianti non risolte: ${report.volumeSummary.s1UnresolvedCount}`);
    }

    doc.setFillColor(241, 245, 249);
    doc.setDrawColor(203, 213, 225);
    doc.roundedRect(margin, curY, contentWidth, 9, 2, 2, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    doc.setTextColor(51, 65, 85);
    doc.text(breakdownParts.join('  |  '), margin + 3, curY + 5.8);
    curY += 12;
  } else {
    curY += 2;
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text('RIEPILOGO ESERCIZI & METRICHE STORICHE REGISTRATE', margin, curY);

  curY += 4;

  doc.setFillColor(30, 41, 59);
  doc.rect(margin, curY, contentWidth, 7, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(255, 255, 255);
  doc.text('ESERCIZIO', margin + 3, curY + 4.8);
  doc.text('STATO / CAT.', margin + 62, curY + 4.8);
  doc.text('PICCO', margin + 98, curY + 4.8);
  doc.text('ULTIMA', margin + 122, curY + 4.8);
  doc.text('SERIE CHIUSE', margin + 145, curY + 4.8);
  doc.text('VOLUME / METRICA', margin + 182, curY + 4.8, { align: 'right' });

  curY += 7;

  report.exercises.slice(0, 14).forEach((ex, idx) => {
    const isEven = idx % 2 === 0;
    doc.setFillColor(isEven ? 255 : 248, isEven ? 255 : 250, isEven ? 255 : 252);
    doc.rect(margin, curY, contentWidth, 6.5, 'F');
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, curY + 6.5, margin + contentWidth, curY + 6.5);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(15, 23, 42);
    const shortName =
      ex.variantName.length > 30 ? ex.variantName.slice(0, 29) + '…' : ex.variantName;
    doc.text(shortName, margin + 3, curY + 4.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    if (ex.isVerified) {
      doc.setTextColor(100, 116, 139);
    } else {
      doc.setTextColor(217, 119, 6);
    }
    doc.text(ex.categoryLabel, margin + 62, curY + 4.5);

    doc.setFont('helvetica', 'bold');
    if (ex.isVerified) {
      doc.setTextColor(16, 185, 129);
    } else {
      doc.setTextColor(180, 83, 9);
    }
    doc.text(ex.maxValueLabel, margin + 98, curY + 4.5);

    doc.setFont('helvetica', 'normal');
    doc.setTextColor(51, 65, 85);
    doc.text(ex.lastValueLabel, margin + 122, curY + 4.5);

    const setsSuffix = ex.isVerified ? (ex.isIsometric ? ' s' : ' r') : '';
    const totalRepsText = ex.totalReps !== null ? `${ex.totalReps}${setsSuffix}` : '—';
    doc.text(
      `${ex.totalSets} s (${totalRepsText})`,
      margin + 145,
      curY + 4.5
    );

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(ex.isVerified ? 15 : 180, ex.isVerified ? 23 : 83, ex.isVerified ? 42 : 9);
    doc.text(ex.volumeOrMetricLabel, margin + 182, curY + 4.5, { align: 'right' });

    curY += 6.5;
  });

  addFooter(1, '{total_pages}');

  // ========================================================
  // PAGES 2+: DETTAGLIO ED EVOLUZIONE NEL TEMPO
  // ========================================================
  let pageNumber = 2;
  const exercisesWithHistory = report.exercises.filter(ex => ex.history && ex.history.length > 0);
  const itemsPerPage = 2;

  for (let i = 0; i < exercisesWithHistory.length; i += itemsPerPage) {
    doc.addPage();
    const batch = exercisesWithHistory.slice(i, i + itemsPerPage);
    let pageY = margin;

    doc.setFillColor(15, 23, 42);
    doc.roundedRect(margin, pageY, contentWidth, 12, 3, 3, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(255, 255, 255);
    doc.text(
      `EVOLUZIONE PRESTAZIONI & VOLUME NEL TEMPO (${i + 1} - ${Math.min(
        i + batch.length,
        exercisesWithHistory.length
      )} di ${exercisesWithHistory.length})`,
      margin + 5,
      pageY + 8
    );
    pageY += 16;

    for (const ex of batch) {
      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(203, 213, 225);
      doc.roundedRect(margin, pageY, contentWidth, 118, 4, 4, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.setTextColor(15, 23, 42);
      doc.text(ex.variantName, margin + 5, pageY + 8);

      doc.setFontSize(7.5);
      doc.setTextColor(ex.isVerified ? 100 : 180, ex.isVerified ? 116 : 83, ex.isVerified ? 139 : 9);
      const subMeta = ex.biometricsNote
        ? `${ex.categoryLabel} • ${ex.biometricsNote}`
        : ex.statusLabel
        ? `${ex.categoryLabel} • ${ex.statusLabel}`
        : `CATEGORIA: ${ex.categoryLabel}`;
      doc.text(subMeta, margin + 5, pageY + 13);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(ex.isVerified ? 16 : 180, ex.isVerified ? 185 : 83, ex.isVerified ? 129 : 9);
      doc.text(`MAX: ${ex.maxValueLabel}`, margin + 84, pageY + 9);

      doc.setTextColor(245, 158, 11);
      const totalPrefix =
        ex.semanticStatus === 's1_resolved'
          ? ex.isWeightedKg || ex.isWeightedPerSide
            ? 'VOLUME'
            : 'TOTALE'
          : 'STATO';
      doc.text(`${totalPrefix}: ${ex.volumeOrMetricLabel}`, margin + 120, pageY + 9);

      doc.setTextColor(71, 85, 105);
      const unitDetail = ex.isVerified ? (ex.isIsometric ? ' sec' : ' reps') : ' val.';
      const totalRepsDetail = ex.totalReps !== null ? `${ex.totalReps}${unitDetail}` : '—';
      doc.text(
        `SERIE: ${ex.totalSets} (${totalRepsDetail})`,
        margin + 158,
        pageY + 9
      );

      const chartDataUrl = renderEvolutionChartToDataUrl(ex, 900, 360);
      if (chartDataUrl) {
        doc.addImage(chartDataUrl, 'PNG', margin + 4, pageY + 16, contentWidth - 8, 70);
      }

      const stripY = pageY + 88;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(100, 116, 139);
      doc.text('CRONOLOGIA ULTIME SEDUTE:', margin + 5, stripY);

      const recentHistory = selectRecentPdfHistory(ex.history, 4);
      const colW = (contentWidth - 10) / 4;

      if (recentHistory.length === 0) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.5);
        doc.setTextColor(148, 163, 184);
        doc.text(
          'Nessuna seduta con data verificabile nella cronologia recente.',
          margin + 5,
          stripY + 8
        );
      } else {
        recentHistory.forEach((h, hIdx) => {
          const hX = margin + 5 + hIdx * colW;
          doc.setFillColor(241, 245, 249);
          doc.roundedRect(hX, stripY + 2, colW - 3, 20, 2, 2, 'F');

          doc.setFont('helvetica', 'bold');
          doc.setFontSize(7);
          doc.setTextColor(30, 41, 59);
          doc.text(h.dateLabel, hX + 2.5, stripY + 7);

          doc.setFont('helvetica', 'bold');
          doc.setFontSize(8);
          doc.setTextColor(
            h.semanticStatus === 's1_resolved' ? 16 : 180,
            h.semanticStatus === 's1_resolved' ? 185 : 83,
            h.semanticStatus === 's1_resolved' ? 129 : 9
          );
          doc.text(h.primaryLabel, hX + 2.5, stripY + 13);

          doc.setFont('helvetica', 'normal');
          doc.setFontSize(6.5);
          doc.setTextColor(100, 116, 139);
          doc.text(`${h.setsCount}s • ${h.secondaryLabel}`, hX + 2.5, stripY + 18.5);
        });
      }

      pageY += 124;
    }

    addFooter(pageNumber, '{total_pages}');
    pageNumber++;
  }

  const dateStr = formatLocalIsoDateStamp(new Date());
  doc.save(`irontrack_report_statistiche_${dateStr}.pdf`);
}
