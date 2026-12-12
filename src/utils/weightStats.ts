import {
  ActiveProgressionPlan,
  CardioUserProfile,
  ExerciseCategory,
  ExerciseMetricKind,
  ExerciseSemanticSnapshot,
  ExerciseVariant,
  ExerciseVariantStats,
  SetEntry,
  VariantWeightHistoryEntry,
  VolumeSemanticsState,
  WorkoutSessionLog
} from '../types/workout';
import {
  classifyExerciseSemantics,
  estimateSemanticHistorical1RM,
  resolveVariantForSemantics
} from './exerciseSemantics';

import {
  compareAscii,
  compareTemporalRecordsAsc,
  compareTemporalRecordsDesc,
  getHistoryEntryTimestampMs,
  getSessionTimestampMs,
  parseValidTimestampMs,
  resolveHistoryEntryTemporalPoint,
  resolveLatestTemporalCandidate,
  resolveSessionTemporalPoint,
  TemporalPrecision,
  TemporalSortableDescriptor,
  TemporalSourceKind
} from './temporal';

export { getHistoryEntryTimestampMs, getSessionTimestampMs };

/**
 * Historical Epley 1RM estimate rounded to 0.1 kg, with no arbitrary rep cap.
 * Distinct from progressionPrograms.ts percent-table calculation (0.5 kg, 15-rep cap).
 */
export function calculateHistoricalEpley1RM(weightKg: number, reps: number): number {
  if (!Number.isFinite(weightKg) || !Number.isFinite(reps) || weightKg <= 0 || reps <= 0) {
    return 0;
  }
  if (reps === 1) {
    return Math.round(weightKg * 10) / 10;
  }
  return Math.round(weightKg * (1 + reps / 30) * 10) / 10;
}

export function toNonNegativeFiniteOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}

/**
 * Evaluates whether a single prescribed set hit its target under rule D1 / H3.
 * Note: targetWeight === 0 allows explicit actualWeight >= 0 (never coerces missing/null fields to 0).
 */
export function isSetTargetHit(
  set: Pick<SetEntry, 'completed' | 'actualReps' | 'targetReps' | 'actualWeight' | 'targetWeight'>
): boolean {
  if (!set.completed) return false;
  const actualReps = toNonNegativeFiniteOrNull(set.actualReps);
  const targetReps = toNonNegativeFiniteOrNull(set.targetReps);
  if (actualReps === null || targetReps === null || actualReps < targetReps) return false;

  const actualWeight = toNonNegativeFiniteOrNull(set.actualWeight);
  const targetWeight = toNonNegativeFiniteOrNull(set.targetWeight);
  if (actualWeight === null || targetWeight === null) return false;
  if (targetWeight > 0) {
    return actualWeight >= targetWeight;
  }
  return actualWeight >= 0;
}

const VALID_SNAPSHOT_CATEGORIES = new Set<ExerciseCategory>([
  'fondamentale',
  'metabolico',
  'braccia',
  'cardio',
  'accessorio',
  'funzionale',
  'core'
]);

const VALID_SNAPSHOT_DEFAULT_UNITS = new Set<ExerciseVariant['defaultUnit']>([
  'kg',
  'kg_lato',
  'ripetizioni',
  'secondi',
  'metri',
  'calorie'
]);

const VALID_SNAPSHOT_METRIC_KINDS = new Set<ExerciseMetricKind>([
  'weighted_bilateral',
  'weighted_per_side',
  'bodyweight_dynamic_strength',
  'bodyweight_non_ponderable',
  'isometric',
  'carry',
  'cardio',
  'med_ball_reps'
]);

const PONDERABLE_SNAPSHOT_METRIC_KINDS = new Set<ExerciseMetricKind>([
  'weighted_bilateral',
  'weighted_per_side',
  'bodyweight_dynamic_strength'
]);

const NON_PONDERABLE_SNAPSHOT_METRIC_KINDS = new Set<ExerciseMetricKind>([
  'bodyweight_non_ponderable',
  'isometric',
  'carry',
  'cardio',
  'med_ball_reps'
]);

const DYNAMIC_BW_SNAPSHOT_DEFAULT_UNITS = new Set<ExerciseVariant['defaultUnit']>([
  'kg',
  'kg_lato',
  'ripetizioni'
]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isNonNegativeFinite(value: unknown): value is number {
  return isFiniteNumber(value) && value >= 0;
}

/**
 * Pure canonical validation predicate aligned 1:1 with backupService.ts (`validateExerciseSemanticSnapshot`).
 * Distinguishes valid S1 snapshots from corrupted/unusable S3 snapshots without silent fallback.
 */
export function isValidExerciseSemanticSnapshot(value: unknown): value is ExerciseSemanticSnapshot {
  if (!isPlainObject(value)) return false;
  if (value.formulaVersion !== 1) return false;
  if (typeof value.variantResolved !== 'boolean') return false;
  if (typeof value.is1RmEligible !== 'boolean') return false;
  if (typeof value.isProgressionEligible !== 'boolean') return false;
  if (typeof value.isWeightedVolumeEligible !== 'boolean') return false;
  if (typeof value.isDynamicBodyweightStrength !== 'boolean') return false;
  if (
    value.hasIncompleteVolumeData !== undefined &&
    typeof value.hasIncompleteVolumeData !== 'boolean'
  ) {
    return false;
  }
  if (value.recordedVolumeKg !== null && !isNonNegativeFinite(value.recordedVolumeKg)) return false;

  if (value.variantResolved === false) {
    if (value.volumeSemantics !== 'unresolved') return false;
    if (
      value.is1RmEligible !== false ||
      value.isProgressionEligible !== false ||
      value.isWeightedVolumeEligible !== false ||
      value.isDynamicBodyweightStrength !== false
    ) {
      return false;
    }
    if (value.recordedVolumeKg !== 0) return false;

    const forbiddenKeys = [
      'resolvedVariantId',
      'metricKind',
      'defaultUnit',
      'category',
      'equipment',
      'parentPattern',
      'bodyweightKgUsed',
      'heightCmUsed',
      'hasIncompleteVolumeData'
    ] as const;
    for (const key of forbiddenKeys) {
      if (value[key] !== undefined) return false;
    }
    return true;
  }

  if (value.volumeSemantics !== 'ponderable' && value.volumeSemantics !== 'non_ponderable') {
    return false;
  }
  if (value.resolvedVariantId !== undefined && !isNonEmptyString(value.resolvedVariantId)) {
    return false;
  }
  if (!VALID_SNAPSHOT_METRIC_KINDS.has(value.metricKind as ExerciseMetricKind)) {
    return false;
  }
  if (!VALID_SNAPSHOT_DEFAULT_UNITS.has(value.defaultUnit as ExerciseVariant['defaultUnit'])) {
    return false;
  }
  if (
    value.category !== undefined &&
    !VALID_SNAPSHOT_CATEGORIES.has(value.category as ExerciseCategory)
  ) {
    return false;
  }
  if (value.equipment !== undefined && !isNonEmptyString(value.equipment)) {
    return false;
  }
  if (value.parentPattern !== undefined && typeof value.parentPattern !== 'string') {
    return false;
  }

  const metricKind = value.metricKind as ExerciseMetricKind;
  const defaultUnit = value.defaultUnit as ExerciseVariant['defaultUnit'];

  if (value.volumeSemantics === 'non_ponderable') {
    if (!NON_PONDERABLE_SNAPSHOT_METRIC_KINDS.has(metricKind)) return false;
    if (
      value.isWeightedVolumeEligible !== false ||
      value.isDynamicBodyweightStrength !== false ||
      value.is1RmEligible !== false ||
      value.isProgressionEligible !== false ||
      value.recordedVolumeKg !== 0 ||
      value.hasIncompleteVolumeData === true
    ) {
      return false;
    }
  } else {
    if (!PONDERABLE_SNAPSHOT_METRIC_KINDS.has(metricKind)) return false;
    if (value.hasIncompleteVolumeData === true) {
      if (value.recordedVolumeKg !== null) return false;
    } else if (!isNonNegativeFinite(value.recordedVolumeKg)) {
      return false;
    }
    if (value.isWeightedVolumeEligible !== true) return false;
    if (value.is1RmEligible !== true) return false;

    if (metricKind === 'weighted_bilateral') {
      if (defaultUnit !== 'kg') return false;
      if (value.isDynamicBodyweightStrength !== false) return false;
      if (value.isProgressionEligible !== true) return false;
    } else if (metricKind === 'weighted_per_side') {
      if (defaultUnit !== 'kg_lato') return false;
      if (value.isDynamicBodyweightStrength !== false) return false;
      if (value.isProgressionEligible !== true) return false;
    } else {
      // bodyweight_dynamic_strength
      if (!DYNAMIC_BW_SNAPSHOT_DEFAULT_UNITS.has(defaultUnit)) return false;
      if (value.isDynamicBodyweightStrength !== true) return false;
      if (value.isProgressionEligible !== false) return false;
    }
  }

  if (!value.isDynamicBodyweightStrength) {
    if (value.bodyweightKgUsed !== undefined || value.heightCmUsed !== undefined) {
      return false;
    }
  } else {
    const hasBw = value.bodyweightKgUsed !== undefined;
    const hasHeight = value.heightCmUsed !== undefined;
    if (hasBw !== hasHeight) return false;
    if (typeof value.recordedVolumeKg === 'number' && value.recordedVolumeKg > 0 && !hasBw) {
      return false;
    }
    if (hasBw && (!isFiniteNumber(value.bodyweightKgUsed) || value.bodyweightKgUsed <= 30)) {
      return false;
    }
    if (hasHeight && (!isFiniteNumber(value.heightCmUsed) || value.heightCmUsed <= 100)) {
      return false;
    }
  }

  return true;
}

export interface VariantSessionEvaluation {
  executed: boolean;
  variantName: string;
  targetHit: boolean;
  completedHistorySets: { weight: number | null; reps: number | null; completed: boolean }[];
  maxWeight: number | null;
  volumeKg: number | null;
  hasIncompleteVolumeData?: boolean;
  volumeSemantics: VolumeSemanticsState;
}

function resolveSessionBlocksVolumeAndSemantics(
  blocks: WorkoutSessionLog['exerciseLogs'],
  hasCompletedSets: boolean,
  sessionId: string,
  existingSessionHistoryEntry?: VariantWeightHistoryEntry
): { volumeKg: number | null; hasIncompleteVolumeData?: boolean; volumeSemantics: VolumeSemanticsState } {
  let hasS3Invalid = false;
  let hasS2Missing = false;
  let hasValidPonderable = false;
  let hasIncompletePonderable = false;
  let hasValidNonPonderable = false;
  let hasValidUnresolved = false;
  let validPonderableVolumeSum = 0;

  for (const block of blocks) {
    if (block.semanticSnapshot !== undefined) {
      if (isValidExerciseSemanticSnapshot(block.semanticSnapshot)) {
        // S1: Valid snapshot
        const snap = block.semanticSnapshot;
        if (snap.volumeSemantics === 'ponderable') {
          hasValidPonderable = true;
          if (snap.hasIncompleteVolumeData === true || snap.recordedVolumeKg === null) {
            hasIncompletePonderable = true;
          } else {
            validPonderableVolumeSum += snap.recordedVolumeKg;
          }
        } else if (snap.volumeSemantics === 'non_ponderable') {
          hasValidNonPonderable = true;
        } else {
          hasValidUnresolved = true;
        }
      } else {
        // S3: Present but unusable snapshot
        hasS3Invalid = true;
      }
    } else {
      // S2: Missing snapshot
      hasS2Missing = true;
    }
  }

  // S3: Never fall back silently to catalog/profile
  if (hasS3Invalid) {
    return { volumeKg: 0, volumeSemantics: 'unknown' };
  }

  // S1: All inspected blocks have valid snapshots
  if (!hasS2Missing) {
    if (hasValidPonderable) {
      if (!hasCompletedSets) {
        return { volumeKg: 0, volumeSemantics: 'ponderable' };
      }
      if (hasIncompletePonderable) {
        return {
          volumeKg: null,
          hasIncompleteVolumeData: true,
          volumeSemantics: 'ponderable'
        };
      }
      const cleanSum = Math.round(validPonderableVolumeSum * 10) / 10;
      return { volumeKg: cleanSum, volumeSemantics: 'ponderable' };
    }
    if (hasValidNonPonderable) {
      return { volumeKg: 0, volumeSemantics: 'non_ponderable' };
    }
    if (hasValidUnresolved) {
      return { volumeKg: 0, volumeSemantics: 'unresolved' };
    }
    return { volumeKg: 0, volumeSemantics: 'unknown' };
  }

  // Mixed S1 + S2 blocks in the same session/variant cannot claim complete certainty
  if (hasValidPonderable || hasValidNonPonderable || hasValidUnresolved) {
    return { volumeKg: 0, volumeSemantics: 'unknown' };
  }

  // S2 (all blocks lack semanticSnapshot): check matching pre-existing session history entry
  if (
    existingSessionHistoryEntry &&
    existingSessionHistoryEntry.source === 'session' &&
    existingSessionHistoryEntry.sessionId === sessionId
  ) {
    const preserved = resolveLegacyEntrySemantics(existingSessionHistoryEntry);
    if (!hasCompletedSets) {
      return {
        volumeKg: 0,
        volumeSemantics: preserved.volumeSemantics
      };
    }
    return preserved;
  }

  // Cold S2 without snapshot or prior reliable session entry -> unknown, 0 volume, no catalog/profile lookup
  return { volumeKg: 0, volumeSemantics: 'unknown' };
}

/**
 * Aggregates all exercise blocks for a given variantId within a single session (Snapshot-First).
 * - S1: uses valid per-block semanticSnapshot (`recordedVolumeKg` & `volumeSemantics`) without consulting catalog/profile.
 * - S2: never fabricates snapshots or reads current catalog/profile; preserves matching reliable session history if supplied, otherwise marks 'unknown' with volume 0.
 * - S3: treats present-but-invalid semanticSnapshot as 'unknown' with volume 0 without fallback.
 * - Dynamically added sets (`isExtra: true`) do not mask missed prescribed sets.
 */
export function evaluateVariantInSession(
  session: WorkoutSessionLog,
  variantId: string,
  _variants: ExerciseVariant[],
  _userProfile: CardioUserProfile,
  existingSessionHistoryEntry?: VariantWeightHistoryEntry
): VariantSessionEvaluation {
  const matchingBlocks = (session.exerciseLogs || []).filter(log => log.variantId === variantId);
  const candidateVariantName =
    matchingBlocks
      .find(b => typeof b.variantName === 'string' && b.variantName.trim().length > 0)
      ?.variantName.trim() ||
    matchingBlocks[0]?.variantName?.trim() ||
    '';
  const variantName = candidateVariantName || variantId;

  if (matchingBlocks.length === 0) {
    return {
      executed: false,
      variantName,
      targetHit: false,
      completedHistorySets: [],
      maxWeight: null,
      volumeKg: 0,
      volumeSemantics: 'unknown'
    };
  }

  const allSets = matchingBlocks.flatMap(block => block.sets || []);
  const completedSets = allSets.filter(s => s.completed === true);

  if (completedSets.length === 0) {
    const { volumeKg, volumeSemantics, hasIncompleteVolumeData } =
      resolveSessionBlocksVolumeAndSemantics(
        matchingBlocks,
        false,
        session.id,
        existingSessionHistoryEntry
      );
    return {
      executed: false,
      variantName,
      targetHit: false,
      completedHistorySets: [],
      maxWeight: null,
      volumeKg,
      ...(hasIncompleteVolumeData ? { hasIncompleteVolumeData: true } : {}),
      volumeSemantics
    };
  }

  const nonExtraSets = allSets.filter(s => s.isExtra !== true);
  const prescribedSets = nonExtraSets.length > 0 ? nonExtraSets : allSets;
  const targetHit = prescribedSets.length > 0 && prescribedSets.every(isSetTargetHit);

  const completedHistorySets = completedSets.map(s => ({
    weight: toNonNegativeFiniteOrNull(s.actualWeight),
    reps: toNonNegativeFiniteOrNull(s.actualReps),
    completed: true
  }));

  const validWeights = completedHistorySets
    .map(s => s.weight)
    .filter((w): w is number => w !== null);
  const maxWeight = validWeights.length > 0 ? Math.max(...validWeights) : null;

  const executedBlocks = matchingBlocks.filter(block =>
    (block.sets || []).some(s => s.completed === true)
  );
  const { volumeKg, volumeSemantics, hasIncompleteVolumeData } =
    resolveSessionBlocksVolumeAndSemantics(
      executedBlocks,
      true,
      session.id,
      existingSessionHistoryEntry
    );

  return {
    executed: true,
    variantName,
    targetHit,
    completedHistorySets,
    maxWeight,
    volumeKg,
    ...(hasIncompleteVolumeData ? { hasIncompleteVolumeData: true } : {}),
    volumeSemantics
  };
}

/**
 * Computes the best historical Estimated 1RM across all eligible completed sets in stats.history.
 * Never combines maxWeightKg from one session with lastUsedReps from another.
 * Respects prsResetAt by excluding pre-reset and undated legacy entries when a reset is active.
 */
export function getBestEstimated1RMFromStats(
  stats: ExerciseVariantStats | undefined,
  variant: Partial<ExerciseVariant> | null | undefined,
  userProfile: CardioUserProfile,
  prsResetAt: number | null = null
): number {
  if (!stats) return 0;

  const semantics = classifyExerciseSemantics(variant);
  if (!semantics.is1RmEligible) {
    return 0;
  }

  let best = 0;
  const history = stats.history || [];

  for (const entry of history) {
    if (prsResetAt !== null) {
      const entryTs = getHistoryEntryTimestampMs(entry);
      if (entryTs === null || entryTs < prsResetAt) {
        continue;
      }
    }

    for (const s of entry.sets || []) {
      if (s.completed !== true) continue;
      if (typeof s.reps !== 'number' || !Number.isFinite(s.reps) || s.reps <= 0) continue;
      if (typeof s.weight !== 'number' || !Number.isFinite(s.weight) || s.weight < 0) continue;

      const est = estimateSemanticHistorical1RM(variant, s.weight, s.reps, userProfile);
      if (est > best) {
        best = est;
      }
    }
  }

  // Fallback for pre-C.2.2 legacy aggregated records without history when no reset is active:
  // use strictly (lastUsedWeightKg, lastUsedReps) from the same performance, never maxWeightKg * lastUsedReps.
  if (best === 0 && history.length === 0 && prsResetAt === null) {
    const reps = toNonNegativeFiniteOrNull(stats.lastUsedReps);
    const weight = toNonNegativeFiniteOrNull(stats.lastUsedWeightKg);
    if (reps !== null && reps > 0 && weight !== null) {
      best = estimateSemanticHistorical1RM(variant, weight, reps, userProfile);
    }
  }

  return best;
}

interface TimedRebuildEvent {
  kind: TemporalSourceKind;
  originalSource?: 'session' | 'manual' | 'legacy';
  timestampMs: number;
  precision: Exclude<TemporalPrecision, 'untimed'>;
  localDayOrdinal: number | null;
  hasExplicitTimestampMs?: boolean;
  date: string;
  sets: { weight?: number | null; reps?: number | null; completed: boolean }[];
  maxWeight: number | null;
  volumeKg: number | null;
  hasIncompleteVolumeData?: boolean;
  volumeSemantics: VolumeSemanticsState;
  sessionId?: string;
  targetHit?: boolean;
  variantName?: string;
  manualSnapshot?: ExerciseSemanticSnapshot;
  contentTieKey: string;
}

function buildRebuildSetContentKey(
  sets: { weight?: number | null; reps?: number | null; completed: boolean }[] | undefined,
  maxWeight: number | null,
  volumeKg: number | null
): string {
  const setsKey = (sets || [])
    .map(s => `${s.completed ? 1 : 0}:${s.weight ?? 'null'}:${s.reps ?? 'null'}`)
    .join(',');
  return `${maxWeight ?? 'null'}|${volumeKg ?? 'null'}|${setsKey}`;
}

function buildTimedEventDescriptor(
  ev: TimedRebuildEvent,
  variantId: string
): TemporalSortableDescriptor {
  return {
    timestampMs: ev.timestampMs,
    precision: ev.precision,
    localDayOrdinal: ev.localDayOrdinal,
    sourceKind: ev.kind,
    sessionId: ev.sessionId,
    rawDate: ev.date || '',
    secondaryIdentityKey: variantId,
    contentTieKey: ev.contentTieKey
  };
}

function buildHistoryEntryDescriptor(
  entry: VariantWeightHistoryEntry,
  variantId: string
): TemporalSortableDescriptor {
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
    secondaryIdentityKey: variantId,
    contentTieKey: buildRebuildSetContentKey(entry.sets, entry.maxWeight, entry.volumeKg)
  };
}

function formatDayOrdinalIsoDate(dayOrdinal: number): string {
  const year = Math.floor(dayOrdinal / 10000);
  const month = Math.floor((dayOrdinal % 10000) / 100);
  const day = dayOrdinal % 100;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function getCompletedSetValidWeights(
  sets: { weight?: number | null; reps?: number | null; completed: boolean }[] | undefined
): number[] {
  const weights: number[] = [];
  for (const s of sets || []) {
    if (s.completed !== true) continue;
    const w = toNonNegativeFiniteOrNull(s.weight);
    if (w !== null) weights.push(w);
  }
  return weights;
}

function getCompletedSetValidReps(
  sets: { weight?: number | null; reps?: number | null; completed: boolean }[] | undefined
): number[] {
  const repsList: number[] = [];
  for (const s of sets || []) {
    if (s.completed !== true) continue;
    const r = toNonNegativeFiniteOrNull(s.reps);
    if (r !== null) repsList.push(r);
  }
  return repsList;
}

function resolveLegacyEntrySemantics(
  entry: VariantWeightHistoryEntry
): { volumeKg: number | null; hasIncompleteVolumeData?: boolean; volumeSemantics: VolumeSemanticsState } {
  // Records without a semantic snapshot MUST NOT be reinterpreted via current catalog/profile:
  // preserve reliable historical volumeKg (>= 0 finite) and valid historical semantics, else 'unknown'.
  const hasValidVolume = isNonNegativeFinite(entry.volumeKg);

  if (
    entry.volumeSemantics === 'non_ponderable' ||
    entry.volumeSemantics === 'unresolved'
  ) {
    return {
      volumeKg: 0,
      volumeSemantics: entry.volumeSemantics
    };
  }
  if (entry.volumeSemantics === 'ponderable') {
    if (entry.hasIncompleteVolumeData === true || entry.volumeKg === null) {
      return {
        volumeKg: null,
        hasIncompleteVolumeData: true,
        volumeSemantics: 'ponderable'
      };
    }
    if (hasValidVolume) {
      return { volumeKg: entry.volumeKg, volumeSemantics: 'ponderable' };
    }
    return { volumeKg: 0, volumeSemantics: 'unknown' };
  }
  return {
    volumeKg: hasValidVolume ? entry.volumeKg : entry.volumeKg === null ? null : 0,
    ...(entry.hasIncompleteVolumeData === true && entry.volumeKg === null
      ? { hasIncompleteVolumeData: true }
      : {}),
    volumeSemantics: 'unknown'
  };
}

function resolveManualEntrySemanticsAndVolume(
  entry: VariantWeightHistoryEntry
): { volumeKg: number | null; hasIncompleteVolumeData?: boolean; volumeSemantics: VolumeSemanticsState } {
  if (entry.manualSnapshot !== undefined) {
    if (isValidExerciseSemanticSnapshot(entry.manualSnapshot)) {
      // S1: Valid manualSnapshot is authoritative over current catalog/profile
      const volumeSemantics = entry.manualSnapshot.volumeSemantics;
      if (volumeSemantics === 'ponderable') {
        if (
          entry.manualSnapshot.hasIncompleteVolumeData === true ||
          entry.manualSnapshot.recordedVolumeKg === null
        ) {
          return {
            volumeKg: null,
            hasIncompleteVolumeData: true,
            volumeSemantics
          };
        }
        return {
          volumeKg: entry.manualSnapshot.recordedVolumeKg,
          volumeSemantics
        };
      }
      return {
        volumeKg: 0,
        volumeSemantics
      };
    }
    // S3: Present but invalid manualSnapshot -> 0 + unknown, no catalog/profile fallback
    return { volumeKg: 0, volumeSemantics: 'unknown' };
  }

  // S2 (Q1-B): Manual entry without manualSnapshot preserves stored historical volume & valid semantics
  return resolveLegacyEntrySemantics(entry);
}

export interface RebuildVariantWeightsInput {
  sessionLogs: WorkoutSessionLog[];
  existingVariantWeights: Record<string, ExerciseVariantStats>;
  variants: ExerciseVariant[];
  userProfile: CardioUserProfile;
  prsResetAt: number | null;
  deletedSessionIds?: Set<string>;
}

/**
 * Pure deterministic Snapshot-First reconstruction of variantWeights from sessionLogs + preserved manual/legacy records.
 * - Independent of array ordering.
 * - Respects prsResetAt (never resurrects pre-reset sessions or untimed legacy data as post-reset).
 * - Preserves full untruncated history for deterministic calculation.
 */
export function rebuildVariantWeightsFromHistory(
  input: RebuildVariantWeightsInput
): Record<string, ExerciseVariantStats> {
  const {
    sessionLogs,
    existingVariantWeights,
    variants,
    userProfile,
    prsResetAt,
    deletedSessionIds
  } = input;

  // 1. Collect all eligible sessions indexed by sessionId -> variantId evaluations
  const eligibleSessions: Array<{
    session: WorkoutSessionLog;
    timestampMs: number;
    precision: Exclude<TemporalPrecision, 'untimed'>;
    localDayOrdinal: number | null;
  }> = [];
  for (const session of sessionLogs || []) {
    if (deletedSessionIds?.has(session.id)) continue;
    const tp = resolveSessionTemporalPoint(session);
    if (tp.timestampMs === null || tp.precision === 'untimed') continue;
    if (prsResetAt !== null && tp.timestampMs < prsResetAt) continue;
    eligibleSessions.push({
      session,
      timestampMs: tp.timestampMs,
      precision: tp.precision,
      localDayOrdinal: tp.localDayOrdinal
    });
  }

  // Gather all candidate variantIds
  const candidateVariantIds = new Set<string>(Object.keys(existingVariantWeights || {}));
  for (const { session } of eligibleSessions) {
    for (const ex of session.exerciseLogs || []) {
      if (ex.variantId) {
        candidateVariantIds.add(ex.variantId);
      }
    }
  }

  const rebuilt: Record<string, ExerciseVariantStats> = {};

  for (const variantId of candidateVariantIds) {
    const existing = existingVariantWeights?.[variantId];
    const existingSessionById = new Map<string, VariantWeightHistoryEntry>();
    for (const h of existing?.history || []) {
      if (h.source === 'session' && h.sessionId && !existingSessionById.has(h.sessionId)) {
        existingSessionById.set(h.sessionId, h);
      }
    }

    const timedEvents: TimedRebuildEvent[] = [];
    const untimedLegacyEntries: VariantWeightHistoryEntry[] = [];
    const preResetPreservedEntries: VariantWeightHistoryEntry[] = [];

    // 2. Build session-derived events deterministically from eligibleSessions (Snapshot-First)
    for (const { session, timestampMs, precision, localDayOrdinal } of eligibleSessions) {
      const evaluation = evaluateVariantInSession(
        session,
        variantId,
        variants,
        userProfile,
        existingSessionById.get(session.id)
      );
      if (!evaluation.executed) continue;
      timedEvents.push({
        kind: 'session',
        originalSource: 'session',
        timestampMs,
        precision,
        localDayOrdinal,
        hasExplicitTimestampMs: precision === 'instant',
        date: session.date,
        sets: evaluation.completedHistorySets,
        maxWeight: evaluation.maxWeight,
        volumeKg: evaluation.volumeKg,
        ...(evaluation.hasIncompleteVolumeData ? { hasIncompleteVolumeData: true } : {}),
        volumeSemantics: evaluation.volumeSemantics,
        sessionId: session.id,
        targetHit: evaluation.targetHit,
        variantName: evaluation.variantName,
        contentTieKey: buildRebuildSetContentKey(
          evaluation.completedHistorySets,
          evaluation.maxWeight,
          evaluation.volumeKg
        )
      });
    }

    // 3. Preserve non-session entries (manual + legacy) without inventing metadata or timestamps
    for (const entry of existing?.history || []) {
      if (entry.source === 'session') {
        // Session entries are authoritatively derived from sessionLogs; orphaned ones are dropped.
        continue;
      }

      const tp = resolveHistoryEntryTemporalPoint(entry);
      const ts = tp.timestampMs;
      if (entry.source === 'manual') {
        const validWeights = getCompletedSetValidWeights(entry.sets);
        const computedMax =
          validWeights.length > 0
            ? Math.max(...validWeights)
            : toNonNegativeFiniteOrNull(entry.maxWeight);
        const {
          volumeKg: manualVolumeKg,
          hasIncompleteVolumeData: manualIncomplete,
          volumeSemantics: manualVolumeSemantics
        } = resolveManualEntrySemanticsAndVolume(entry);

        if (ts === null || tp.precision === 'untimed') {
          // Malformed manual entry without timestamp cannot be treated as reliable post-reset data.
          const normalizedUntimedManual: VariantWeightHistoryEntry = {
            ...entry,
            maxWeight: computedMax,
            volumeKg: manualVolumeKg,
            ...(manualIncomplete ? { hasIncompleteVolumeData: true } : {}),
            volumeSemantics: manualVolumeSemantics
          };
          if (!manualIncomplete) delete normalizedUntimedManual.hasIncompleteVolumeData;
          if (prsResetAt !== null) {
            preResetPreservedEntries.push(normalizedUntimedManual);
          } else {
            untimedLegacyEntries.push(normalizedUntimedManual);
          }
          continue;
        }
        if (prsResetAt !== null && ts < prsResetAt) {
          const preResetEntry: VariantWeightHistoryEntry = {
            ...entry,
            maxWeight: computedMax,
            volumeKg: manualVolumeKg,
            ...(manualIncomplete ? { hasIncompleteVolumeData: true } : {}),
            volumeSemantics: manualVolumeSemantics
          };
          if (!manualIncomplete) delete preResetEntry.hasIncompleteVolumeData;
          preResetPreservedEntries.push(preResetEntry);
          continue;
        }
        timedEvents.push({
          kind: 'manual',
          originalSource: 'manual',
          timestampMs: ts,
          precision: tp.precision,
          localDayOrdinal: tp.localDayOrdinal,
          hasExplicitTimestampMs:
            typeof entry.timestampMs === 'number' &&
            Number.isFinite(entry.timestampMs) &&
            entry.timestampMs > 0,
          date: entry.date,
          sets: entry.sets,
          maxWeight: computedMax,
          volumeKg: manualVolumeKg,
          ...(manualIncomplete ? { hasIncompleteVolumeData: true } : {}),
          volumeSemantics: manualVolumeSemantics,
          ...(entry.manualSnapshot !== undefined ? { manualSnapshot: entry.manualSnapshot } : {}),
          contentTieKey: buildRebuildSetContentKey(entry.sets, computedMax, manualVolumeKg)
        });
      } else {
        // Legacy entry ('legacy' or undefined source): preserve original volume & metadata;
        // records without a semantic snapshot must stay 'unknown'.
        const {
          volumeKg: legacyVolumeKg,
          hasIncompleteVolumeData: legacyIncomplete,
          volumeSemantics: legacyVolumeSemantics
        } = resolveLegacyEntrySemantics(entry);

        if (ts === null || tp.precision === 'untimed') {
          const untimedOut: VariantWeightHistoryEntry = {
            ...entry,
            volumeKg: legacyVolumeKg,
            ...(legacyIncomplete ? { hasIncompleteVolumeData: true } : {}),
            volumeSemantics: legacyVolumeSemantics
          };
          if (!legacyIncomplete) delete untimedOut.hasIncompleteVolumeData;
          untimedLegacyEntries.push(untimedOut);
        } else if (prsResetAt !== null && ts < prsResetAt) {
          const preResetOut: VariantWeightHistoryEntry = {
            ...entry,
            volumeKg: legacyVolumeKg,
            ...(legacyIncomplete ? { hasIncompleteVolumeData: true } : {}),
            volumeSemantics: legacyVolumeSemantics
          };
          if (!legacyIncomplete) delete preResetOut.hasIncompleteVolumeData;
          preResetPreservedEntries.push(preResetOut);
        } else {
          const validWeights = getCompletedSetValidWeights(entry.sets);
          const computedMax =
            validWeights.length > 0
              ? Math.max(...validWeights)
              : toNonNegativeFiniteOrNull(entry.maxWeight);
          timedEvents.push({
            kind: 'legacy',
            originalSource: entry.source,
            timestampMs: ts,
            precision: tp.precision,
            localDayOrdinal: tp.localDayOrdinal,
            hasExplicitTimestampMs:
              typeof entry.timestampMs === 'number' &&
              Number.isFinite(entry.timestampMs) &&
              entry.timestampMs > 0,
            date: entry.date,
            sets: entry.sets,
            maxWeight: computedMax,
            volumeKg: legacyVolumeKg,
            ...(legacyIncomplete ? { hasIncompleteVolumeData: true } : {}),
            volumeSemantics: legacyVolumeSemantics,
            targetHit: entry.targetHit,
            contentTieKey: buildRebuildSetContentKey(entry.sets, computedMax, legacyVolumeKg)
          });
        }
      }
    }

    // 4. Sort timed events deterministically using total presentation comparators
    const sortedTimedAsc = [...timedEvents].sort((a, b) =>
      compareTemporalRecordsAsc(
        buildTimedEventDescriptor(a, variantId),
        buildTimedEventDescriptor(b, variantId)
      )
    );
    const sortedTimedDesc = [...timedEvents].sort((a, b) =>
      compareTemporalRecordsDesc(
        buildTimedEventDescriptor(a, variantId),
        buildTimedEventDescriptor(b, variantId)
      )
    );
    const sortedPreResetPreserved = [...preResetPreservedEntries].sort((a, b) =>
      compareTemporalRecordsDesc(
        buildHistoryEntryDescriptor(a, variantId),
        buildHistoryEntryDescriptor(b, variantId)
      )
    );
    const sortedUntimedLegacy = [...untimedLegacyEntries].sort((a, b) =>
      compareTemporalRecordsDesc(
        buildHistoryEntryDescriptor(a, variantId),
        buildHistoryEntryDescriptor(b, variantId)
      )
    );

    // 5. Compute progressionStreak (D1)
    let progressionStreak = 0;
    for (const ev of sortedTimedAsc) {
      if (ev.kind === 'manual') {
        // Manual entries never increment or reset progressionStreak.
        continue;
      }
      if (ev.kind === 'session') {
        progressionStreak = ev.targetHit ? progressionStreak + 1 : 0;
      } else if (ev.targetHit !== undefined) {
        progressionStreak = ev.targetHit ? progressionStreak + 1 : 0;
      }
    }

    // 6. Compute maxWeightKg, lastUsedWeightKg, lastUsedReps, lastTrainedDate (D2 + R-B2-01/02/03)
    // Distinguishes explicit 0 from missing/null and resolves semantic recency via resolveLatestTemporalCandidate.
    let maxWeightKg: number | null = null;
    let lastUsedWeightKg: number | null = null;
    let lastUsedReps: number | null = null;
    let lastTrainedDate = '';

    interface RecencyAggregateCandidate {
      lastWeight: number | null;
      lastReps: number | null;
      date: string;
      descriptor: TemporalSortableDescriptor;
    }
    const recencyCandidates: RecencyAggregateCandidate[] = [];

    for (const ev of sortedTimedAsc) {
      const validWeights = getCompletedSetValidWeights(ev.sets);
      const validReps = getCompletedSetValidReps(ev.sets);
      if (validWeights.length === 0 && validReps.length === 0) continue;

      for (const w of validWeights) {
        if (maxWeightKg === null || w > maxWeightKg) {
          maxWeightKg = w;
        }
      }

      recencyCandidates.push({
        lastWeight: validWeights.length > 0 ? validWeights[validWeights.length - 1] : null,
        lastReps: validReps.length > 0 ? validReps[validReps.length - 1] : null,
        date: ev.date,
        descriptor: buildTimedEventDescriptor(ev, variantId)
      });
    }

    // Cautious legacy handling ONLY when no reset invalidates historical reliability
    let usedLegacyAggregateFallback = false;
    if (prsResetAt === null) {
      for (const leg of sortedUntimedLegacy) {
        const validWeights = getCompletedSetValidWeights(leg.sets);
        const validReps = getCompletedSetValidReps(leg.sets);
        for (const w of validWeights) {
          if (maxWeightKg === null || w > maxWeightKg) {
            maxWeightKg = w;
          }
        }
        if (validWeights.length > 0 || validReps.length > 0) {
          recencyCandidates.push({
            lastWeight: validWeights.length > 0 ? validWeights[validWeights.length - 1] : null,
            lastReps: validReps.length > 0 ? validReps[validReps.length - 1] : null,
            date: leg.date,
            descriptor: buildHistoryEntryDescriptor(leg, variantId)
          });
        }
      }
    }

    const recencyResolution = resolveLatestTemporalCandidate(recencyCandidates, {
      getDescriptor: c => c.descriptor,
      areValuesConcordant: (a, b) =>
        a.lastWeight === b.lastWeight && a.lastReps === b.lastReps
    });

    if (recencyResolution.status === 'ambiguous' || recencyResolution.status === 'empty') {
      lastUsedWeightKg = null;
      lastUsedReps = null;
      lastTrainedDate = '';
    } else if (recencyResolution.status === 'shared_value' && recencyResolution.winner !== null) {
      lastUsedWeightKg = recencyResolution.winner.lastWeight;
      lastUsedReps = recencyResolution.winner.lastReps;
      const maximal = recencyResolution.maximalCandidates;
      const allSameExactDate =
        maximal.length > 0 && maximal.every(m => m.date === maximal[0].date);
      const allSameTimestampAndPrecision =
        maximal.length > 0 &&
        maximal[0].descriptor.timestampMs !== null &&
        maximal.every(
          m =>
            m.descriptor.timestampMs === maximal[0].descriptor.timestampMs &&
            m.descriptor.precision === maximal[0].descriptor.precision
        );
      if (allSameExactDate || allSameTimestampAndPrecision) {
        lastTrainedDate = recencyResolution.winner.date;
      } else {
        const sharedDay = maximal[0]?.descriptor.localDayOrdinal;
        lastTrainedDate =
          typeof sharedDay === 'number' && Number.isFinite(sharedDay)
            ? formatDayOrdinalIsoDate(sharedDay)
            : '';
      }
    } else if (recencyResolution.winner !== null) {
      lastUsedWeightKg = recencyResolution.winner.lastWeight;
      lastUsedReps = recencyResolution.winner.lastReps;
      lastTrainedDate = recencyResolution.winner.date;
    }

    if (prsResetAt === null) {
      const existingMax = toNonNegativeFiniteOrNull(existing?.maxWeightKg);
      const existingLastW = toNonNegativeFiniteOrNull(existing?.lastUsedWeightKg);
      const existingLastR = toNonNegativeFiniteOrNull(existing?.lastUsedReps);
      const hadLegacyAggregateWithoutHistory =
        Boolean(existing) &&
        (existing?.history?.length ?? 0) === 0 &&
        Boolean(existing?.lastTrainedDate?.trim()) &&
        ((existingMax ?? 0) > 0 || (existingLastW ?? 0) > 0 || (existingLastR ?? 0) > 0);

      if (hadLegacyAggregateWithoutHistory && existing) {
        usedLegacyAggregateFallback = true;
        if (existingMax !== null && (maxWeightKg === null || existingMax > maxWeightKg)) {
          maxWeightKg = existingMax;
        }
        if (recencyResolution.status === 'empty') {
          lastUsedWeightKg = existingLastW;
          lastUsedReps = existingLastR;
          lastTrainedDate = existing.lastTrainedDate;
          progressionStreak = existing.progressionStreak || 0;
        }
      }
    }

    // 7. Build full untruncated history (newest timed events first, then preserved untimed/pre-reset entries)
    const timedHistoryEntries: VariantWeightHistoryEntry[] = sortedTimedDesc.map(ev => {
      if (ev.kind === 'session') {
        return {
          date: ev.date,
          sets: ev.sets,
          maxWeight: ev.maxWeight,
          volumeKg: ev.volumeKg,
          ...(ev.hasIncompleteVolumeData ? { hasIncompleteVolumeData: true } : {}),
          volumeSemantics: ev.volumeSemantics,
          source: 'session',
          sessionId: ev.sessionId,
          ...(ev.hasExplicitTimestampMs ? { timestampMs: ev.timestampMs } : {}),
          targetHit: ev.targetHit
        };
      }
      if (ev.kind === 'manual') {
        return {
          date: ev.date,
          sets: ev.sets,
          maxWeight: ev.maxWeight,
          volumeKg: ev.volumeKg,
          ...(ev.hasIncompleteVolumeData ? { hasIncompleteVolumeData: true } : {}),
          volumeSemantics: ev.volumeSemantics,
          source: 'manual',
          ...(ev.hasExplicitTimestampMs ? { timestampMs: ev.timestampMs } : {}),
          ...(ev.manualSnapshot !== undefined ? { manualSnapshot: ev.manualSnapshot } : {})
        };
      }
      // Timed legacy: preserve optionality of source/timestampMs/targetHit without inventing metadata
      const legacyOut: VariantWeightHistoryEntry = {
        date: ev.date,
        sets: ev.sets,
        maxWeight: ev.maxWeight,
        volumeKg: ev.volumeKg,
        ...(ev.hasIncompleteVolumeData ? { hasIncompleteVolumeData: true } : {}),
        volumeSemantics: ev.volumeSemantics
      };
      if (ev.originalSource !== undefined) legacyOut.source = ev.originalSource;
      if (ev.hasExplicitTimestampMs) {
        legacyOut.timestampMs = ev.timestampMs;
      }
      if (ev.targetHit !== undefined) legacyOut.targetHit = ev.targetHit;
      return legacyOut;
    });

    const outputHistory: VariantWeightHistoryEntry[] = [
      ...timedHistoryEntries,
      ...sortedPreResetPreserved,
      ...sortedUntimedLegacy
    ];

    if (outputHistory.length === 0 && !usedLegacyAggregateFallback) {
      // Remove empty/phantom keys cleanly so deleted sessions do not leave synthetic zero records.
      continue;
    }

    let latestSessionVariantName: string | undefined;
    for (const ev of sortedTimedDesc) {
      if (ev.kind === 'session' && ev.variantName && ev.variantName.trim().length > 0) {
        const trimmedName = ev.variantName.trim();
        if (trimmedName !== variantId) {
          latestSessionVariantName = trimmedName;
          break;
        } else if (!latestSessionVariantName) {
          latestSessionVariantName = trimmedName;
        }
      }
    }
    const existingVariantName = existing?.variantName?.trim();
    const catalogByIdName = (variants || []).find(v => v.id === variantId)?.name?.trim();
    const resolvedDisplayName =
      latestSessionVariantName ||
      existingVariantName ||
      catalogByIdName ||
      variantId;

    rebuilt[variantId] = {
      variantId,
      variantName: resolvedDisplayName,
      maxWeightKg,
      lastUsedWeightKg,
      lastUsedReps,
      lastTrainedDate,
      progressionStreak,
      history: outputHistory
    };
  }

  return rebuilt;
}

/**
 * Finds the most recent completed set weight from sessionLogs ordered canonically (newest first).
 * Respects prsResetAt and treats 0 kg as a valid recorded weight.
 */
export function getLatestCompletedWeightFromSessions(
  sessionLogs: WorkoutSessionLog[],
  variantId: string,
  variantName: string | undefined,
  prsResetAt: number | null,
  variants: ExerciseVariant[] = []
): { found: boolean; weight: number } {
  const normName = variantName ? variantName.toLowerCase().trim() : '';
  const targetVar = variants.length > 0 ? variants.find(v => v.id === variantId) : undefined;
  const targetSem = targetVar ? classifyExerciseSemantics(targetVar) : null;

  const candidates: Array<{
    weight: number;
    descriptor: TemporalSortableDescriptor;
  }> = [];

  for (const session of sessionLogs || []) {
    const tp = resolveSessionTemporalPoint(session);
    if (tp.timestampMs === null || (prsResetAt !== null && tp.timestampMs < prsResetAt)) {
      continue;
    }

    (session.exerciseLogs || []).forEach((ex, blockIndex) => {
      const isMatch = (() => {
        if (ex.variantId === variantId) return true;
        if (!normName || ex.variantName.toLowerCase().trim() !== normName) return false;
        if (variants.length > 0) {
          if (!targetVar || !targetSem) return false;
          const exVar = variants.find(v => v.id === ex.variantId);
          if (!exVar) return false;
          const exSem = classifyExerciseSemantics(exVar);
          if (
            exSem.defaultUnit !== targetSem.defaultUnit ||
            exSem.metricKind !== targetSem.metricKind
          ) {
            return false;
          }
        }
        return true;
      })();
      if (!isMatch) return;

      const completedSets = (ex.sets || []).filter(
        s =>
          s.completed === true &&
          typeof s.actualWeight === 'number' &&
          Number.isFinite(s.actualWeight) &&
          s.actualWeight >= 0
      );
      if (completedSets.length === 0) return;

      const lastWeight = toNonNegativeFiniteOrNull(
        completedSets[completedSets.length - 1].actualWeight
      );
      if (lastWeight === null) return;

      candidates.push({
        weight: lastWeight,
        descriptor: {
          timestampMs: tp.timestampMs,
          precision: tp.precision,
          localDayOrdinal: tp.localDayOrdinal,
          sourceKind: 'session',
          sessionId: session.id,
          blockIndex,
          rawDate: session.date || '',
          secondaryIdentityKey: `${session.routineId || ''}|${session.routineTitle || ''}`,
          contentTieKey: `${lastWeight}|${completedSets.length}`
        }
      });
    });
  }

  const recency = resolveLatestTemporalCandidate(candidates, {
    getDescriptor: c => c.descriptor,
    areValuesConcordant: (a, b) => a.weight === b.weight
  });

  if (recency.status === 'ambiguous' || recency.status === 'empty' || recency.winner === null) {
    return { found: false, weight: 0 };
  }

  return {
    found: true,
    weight: recency.winner.weight
  };
}

/**
 * Reconciles activeProgression after a session is deleted from sessionLogs.
 * Removes the matching completedSessions entry, recomputes latestEstimated1RM without
 * monotonic stale maxes, and resets cursor/status/lastFeedback to match surviving sessions.
 */
export function reconcileActiveProgressionAfterSessionDelete(
  plan: ActiveProgressionPlan | null,
  deletedSessionId: string,
  variants?: ExerciseVariant[]
): ActiveProgressionPlan | null {
  if (!plan) return null;
  const hadSession = (plan.completedSessions || []).some(cs => cs.sessionId === deletedSessionId);
  if (!hadSession) {
    return plan;
  }

  const remaining = (plan.completedSessions || []).filter(cs => cs.sessionId !== deletedSessionId);

  const updatedLifts = plan.lifts.map(lift => {
    if (variants !== undefined) {
      const resolvedVar = resolveVariantForSemantics(lift.variantId, lift.variantName, variants);
      if (!resolvedVar) {
        // Variante non risolta: conserva eventuale latestEstimated1RM legacy senza promuoverlo,
        // modificarlo o crearlo se assente.
        return lift;
      }
      const isEligibleFor1RM = classifyExerciseSemantics(resolvedVar).is1RmEligible;
      if (!isEligibleFor1RM) {
        // Variante risolta e non idonea: rimuove eventuali residui obsoleti di latestEstimated1RM.
        if (lift.latestEstimated1RM !== undefined) {
          const { latestEstimated1RM: _removed, ...rest } = lift;
          return rest;
        }
        return lift;
      }
    }

    let bestEst = 0;
    for (const cs of remaining) {
      for (const summary of cs.liftsSummary || []) {
        if (summary.variantId === lift.variantId && summary.bestEstimated1RM > bestEst) {
          bestEst = summary.bestEstimated1RM;
        }
      }
    }
    if (bestEst > 0) {
      return { ...lift, latestEstimated1RM: bestEst };
    }
    const { latestEstimated1RM: _removed, ...rest } = lift;
    return rest;
  });

  if (remaining.length === 0) {
    const { lastFeedback: _removedFeedback, ...restPlan } = plan;
    return {
      ...restPlan,
      lifts: updatedLifts,
      currentWeek: 1,
      currentDayInWeek: 1,
      status: 'active',
      completedSessions: []
    };
  }

  // Determine the highest completed slot remaining (matching finishWorkout's slot cursor rules)
  const sortedBySlotDesc = [...remaining].sort((a, b) => {
    if (b.weekNumber !== a.weekNumber) return b.weekNumber - a.weekNumber;
    if (b.dayInWeek !== a.dayInWeek) return b.dayInWeek - a.dayInWeek;
    const bTs = parseValidTimestampMs(b.date);
    const aTs = parseValidTimestampMs(a.date);
    if (aTs !== null && bTs === null) return -1;
    if (aTs === null && bTs !== null) return 1;
    if (aTs !== null && bTs !== null && bTs !== aTs) return bTs - aTs;
    return compareAscii(b.sessionId || '', a.sessionId || '');
  });

  const highestSlot = sortedBySlotDesc[0];
  let nextWeek = 1;
  let nextDay = 1;
  let nextStatus: 'active' | 'completed' = 'active';

  if (highestSlot.dayInWeek < plan.daysPerWeek) {
    nextWeek = highestSlot.weekNumber;
    nextDay = highestSlot.dayInWeek + 1;
  } else if (highestSlot.weekNumber < plan.totalWeeks) {
    nextWeek = highestSlot.weekNumber + 1;
    nextDay = 1;
  } else {
    nextWeek = plan.totalWeeks;
    nextDay = plan.daysPerWeek;
    nextStatus = 'completed';
  }

  nextWeek = Math.min(plan.totalWeeks, Math.max(1, nextWeek));
  nextDay = Math.min(plan.daysPerWeek, Math.max(1, nextDay));

  // Derive lastFeedback from the chronologically latest surviving progression session
  const sortedChronoDesc = [...remaining].sort((a, b) => {
    const bTs = parseValidTimestampMs(b.date);
    const aTs = parseValidTimestampMs(a.date);
    if (aTs !== null && bTs === null) return -1;
    if (aTs === null && bTs !== null) return 1;
    if (aTs !== null && bTs !== null && bTs !== aTs) return bTs - aTs;
    if (b.weekNumber !== a.weekNumber) return b.weekNumber - a.weekNumber;
    if (b.dayInWeek !== a.dayInWeek) return b.dayInWeek - a.dayInWeek;
    return compareAscii(b.sessionId || '', a.sessionId || '');
  });

  const latestFeedbackSession = sortedChronoDesc[0];
  const adh = latestFeedbackSession.adherencePct;
  const lastFeedback: NonNullable<ActiveProgressionPlan['lastFeedback']> =
    nextStatus === 'completed'
      ? {
          date: latestFeedbackSession.date,
          adherencePct: adh,
          tone: adh >= 90 ? 'positive' : 'caution',
          message: `Ciclo di ${plan.totalWeeks} settimane completato (${adh}% nell'ultima seduta).`,
          suggestion:
            'La progressione ha raggiunto la settimana finale impostata: aggiorna i carichi e ricomincia un nuovo ciclo.'
        }
      : adh >= 103
        ? {
            date: latestFeedbackSession.date,
            adherencePct: adh,
            tone: 'positive',
            message: `Ottima risposta: hai chiuso al ${adh}% del volume previsto.`,
            suggestion: 'Puoi proseguire regolarmente o alzare il riferimento di +2,5 kg.'
          }
        : adh >= 90
          ? {
              date: latestFeedbackSession.date,
              adherencePct: adh,
              tone: 'on_track',
              message: `Seduta centrata in pieno target (${adh}% del previsto).`,
              suggestion: 'Adattamento coerente: passa alla prossima seduta del ciclo.'
            }
          : {
              date: latestFeedbackSession.date,
              adherencePct: adh,
              tone: 'caution',
              message: `Volume eseguito al ${adh}% del previsto.`,
              suggestion:
                'Possibile fatica accumulata: valuta di ripetere la seduta o ridurre il riferimento di -2,5 kg.'
            };

  return {
    ...plan,
    lifts: updatedLifts,
    currentWeek: nextWeek,
    currentDayInWeek: nextDay,
    status: nextStatus,
    lastFeedback,
    completedSessions: remaining
  };
}
