import type {
  ExerciseLogItem,
  ExerciseSemanticSnapshot,
  ResolvedExerciseSemanticSnapshot,
  UnresolvedExerciseSemanticSnapshot,
  VariantWeightHistoryEntry,
  WorkoutSessionLog
} from '../types/workout';
import { getSemanticUnitLabel } from './exerciseSemantics';
import { isValidExerciseSemanticSnapshot } from './weightStats';

export type SemanticSnapshotStatus = 's1' | 's2' | 's3';

export type HistoryVolumePresentationKind =
  | 's1_ponderable'
  | 's1_non_ponderable'
  | 's1_unresolved'
  | 's2_unverified_volume'
  | 's2_unverified_missing'
  | 's3_invalid';

export type HistoryVolumeTone = 'verified' | 'neutral' | 'caution';

export type PrimaryMetricSemanticContext =
  | {
      status: 's1_resolved';
      snapshot: ResolvedExerciseSemanticSnapshot;
    }
  | {
      status: 's1_unresolved';
      snapshot: UnresolvedExerciseSemanticSnapshot;
    }
  | {
      status: 's2';
      hasRecoverableHistoricalData: boolean;
    }
  | {
      status: 's3';
    };

export interface HistoryVolumePresentation {
  snapshotStatus: SemanticSnapshotStatus;
  kind: HistoryVolumePresentationKind;
  tone: HistoryVolumeTone;
  /** Explicit discriminated context for primary metric formatting without catalog fallback. */
  primaryMetricContext: PrimaryMetricSemanticContext;
  /** Verified ponderable volume in kg (non-per-side), or null when not verified ponderable. */
  verifiedVolumeKg: number | null;
  /** Verified ponderable volume in kg/lato when recorded per side, or null. */
  verifiedVolumeKgPerSide: number | null;
  /**
   * Unverified S2 historical volume whose original unit (kg, kg/lato, etc.) cannot be verified.
   * Kept strictly separate from verifiedVolumeKg and verifiedVolumeKgPerSide.
   */
  unverifiedHistoricalVolumeUnknownUnit: number | null;
  /** Primary short value shown on the history row (e.g. "500 kg", "0 kg", "~650", "—"). */
  valueText: string;
  /** Compact inline prefix+value (e.g. "Vol 500 kg", "Vol 0 kg", "Vol ~650", "Vol —"). */
  compactText: string;
  /** Explicit non-color-only semantic status label when not a pure S1 ponderable row. */
  statusLabel: string | null;
  /** Optional snapshot biometric note for S1 dynamic bodyweight strength rows. */
  biometricsNote: string | null;
  /** Optional supplementary note (e.g. mixed blocks within the same session/variant). */
  mixedBlocksNote: string | null;
  /** Accessible description for screen readers and tests. */
  ariaLabel: string;
  /** Canonical S1 snapshot when uniquely resolved for primary metric rendering, otherwise null. */
  resolvedSnapshot: ExerciseSemanticSnapshot | null;
}

export interface HistoryVolumeAggregationSummary {
  verifiedVolumeKg: number;
  verifiedVolumeKgPerSide: number;
  unverifiedHistoricalVolumeUnknownUnit: number;
  s1PonderableCount: number;
  s1NonPonderableCount: number;
  s1UnresolvedCount: number;
  s2WithHistoricalVolumeCount: number;
  s2MissingCount: number;
  s3InvalidCount: number;
}

function formatVolumeNumber(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const rounded = Math.round(value * 10) / 10;
  return String(rounded);
}

function hasRecoverablePositiveVolume(entry: VariantWeightHistoryEntry): boolean {
  return (
    entry.hasIncompleteVolumeData !== true &&
    typeof entry.volumeKg === 'number' &&
    Number.isFinite(entry.volumeKg) &&
    entry.volumeKg > 0 &&
    entry.volumeSemantics !== 'non_ponderable' &&
    entry.volumeSemantics !== 'unresolved'
  );
}

function hasRecoverableRawSets(entry: VariantWeightHistoryEntry): boolean {
  const completedSets = (entry.sets || []).filter(s => s.completed === true);
  if (completedSets.length === 0) return false;

  const validWeights = completedSets
    .map(s => s.weight)
    .filter((w): w is number => typeof w === 'number' && Number.isFinite(w) && w >= 0);
  const validReps = completedSets
    .map(s => s.reps)
    .filter((r): r is number => typeof r === 'number' && Number.isFinite(r) && r >= 0);

  if (validWeights.length === 0 && validReps.length === 0) return false;

  const entryMaxWeight =
    typeof entry.maxWeight === 'number' && Number.isFinite(entry.maxWeight) && entry.maxWeight >= 0
      ? entry.maxWeight
      : null;
  const bestWeight =
    entryMaxWeight ?? (validWeights.length > 0 ? Math.max(...validWeights) : null);
  const bestReps = validReps.length > 0 ? Math.max(...validReps) : null;

  return (bestWeight !== null && bestWeight > 0) || (bestReps !== null && bestReps > 0);
}

function buildS2Presentation(
  entry: VariantWeightHistoryEntry,
  mixedBlocksNote: string | null = null
): HistoryVolumePresentation {
  const hasVolume = hasRecoverablePositiveVolume(entry);
  const hasRawSets = hasRecoverableRawSets(entry);
  const primaryMetricContext: PrimaryMetricSemanticContext = {
    status: 's2',
    hasRecoverableHistoricalData: hasVolume || hasRawSets
  };

  const volumeKg = entry.volumeKg;
  if (hasVolume && typeof volumeKg === 'number') {
    const formatted = formatVolumeNumber(volumeKg);
    const statusLabel = 'Volume storico non verificato — unità sconosciuta';
    return {
      snapshotStatus: 's2',
      kind: 's2_unverified_volume',
      tone: 'caution',
      primaryMetricContext,
      verifiedVolumeKg: null,
      verifiedVolumeKgPerSide: null,
      unverifiedHistoricalVolumeUnknownUnit: entry.volumeKg,
      valueText: `~${formatted}`,
      compactText: `Vol ~${formatted}`,
      statusLabel,
      biometricsNote: null,
      mixedBlocksNote,
      ariaLabel: `Volume storico non verificato — unità sconosciuta: circa ${formatted}`,
      resolvedSnapshot: null
    };
  }

  const statusLabel = 'Semantica non verificabile';
  return {
    snapshotStatus: 's2',
    kind: 's2_unverified_missing',
    tone: 'neutral',
    primaryMetricContext,
    verifiedVolumeKg: null,
    verifiedVolumeKgPerSide: null,
    unverifiedHistoricalVolumeUnknownUnit: null,
    valueText: '—',
    compactText: 'Vol —',
    statusLabel,
    biometricsNote: null,
    mixedBlocksNote,
    ariaLabel: 'Volume non disponibile: semantica non verificabile',
    resolvedSnapshot: null
  };
}

function buildS3Presentation(): HistoryVolumePresentation {
  const statusLabel = 'Snapshot non valido';
  return {
    snapshotStatus: 's3',
    kind: 's3_invalid',
    tone: 'caution',
    primaryMetricContext: { status: 's3' },
    verifiedVolumeKg: null,
    verifiedVolumeKgPerSide: null,
    unverifiedHistoricalVolumeUnknownUnit: null,
    valueText: '—',
    compactText: 'Vol —',
    statusLabel,
    biometricsNote: null,
    mixedBlocksNote: null,
    ariaLabel: 'Volume non disponibile: snapshot non valido',
    resolvedSnapshot: null
  };
}

function buildBiometricsNoteFromSnapshots(
  snapshots: ResolvedExerciseSemanticSnapshot[]
): string | null {
  for (const snap of snapshots) {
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
  }
  return null;
}

function toPrimaryMetricContext(
  snapshot: ExerciseSemanticSnapshot
): PrimaryMetricSemanticContext {
  if (snapshot.variantResolved) {
    return { status: 's1_resolved', snapshot };
  }
  return { status: 's1_unresolved', snapshot };
}

function buildS1PresentationFromSnapshots(
  snapshots: ExerciseSemanticSnapshot[]
): HistoryVolumePresentation {
  const ponderableKgSnaps: ResolvedExerciseSemanticSnapshot[] = [];
  const ponderablePerSideSnaps: ResolvedExerciseSemanticSnapshot[] = [];
  const nonPonderableSnaps: ResolvedExerciseSemanticSnapshot[] = [];
  const unresolvedSnaps: UnresolvedExerciseSemanticSnapshot[] = [];

  for (const snap of snapshots) {
    if (!snap.variantResolved) {
      unresolvedSnaps.push(snap);
    } else if (snap.volumeSemantics === 'ponderable') {
      if (snap.metricKind === 'weighted_per_side' || snap.defaultUnit === 'kg_lato') {
        ponderablePerSideSnaps.push(snap);
      } else {
        ponderableKgSnaps.push(snap);
      }
    } else {
      nonPonderableSnaps.push(snap);
    }
  }

  const allResolvedSnaps = [
    ...ponderableKgSnaps,
    ...ponderablePerSideSnaps,
    ...nonPonderableSnaps
  ];
  const primarySnapshot: ExerciseSemanticSnapshot =
    ponderableKgSnaps[0] ||
    ponderablePerSideSnaps[0] ||
    nonPonderableSnaps[0] ||
    unresolvedSnaps[0] ||
    snapshots[0];

  const primaryMetricContext = toPrimaryMetricContext(primarySnapshot);

  const hasPonderable = ponderableKgSnaps.length > 0 || ponderablePerSideSnaps.length > 0;
  if (hasPonderable) {
    const isSnapIncomplete = (s: ResolvedExerciseSemanticSnapshot): boolean =>
      s.hasIncompleteVolumeData === true ||
      typeof s.recordedVolumeKg !== 'number' ||
      !Number.isFinite(s.recordedVolumeKg);

    const hasIncompleteKg = ponderableKgSnaps.some(isSnapIncomplete);
    const hasIncompletePerSide = ponderablePerSideSnaps.some(isSnapIncomplete);

    const sumKg =
      ponderableKgSnaps.length > 0 && !hasIncompleteKg
        ? Math.round(
            ponderableKgSnaps.reduce((acc, s) => acc + (s.recordedVolumeKg ?? 0), 0) * 10
          ) / 10
        : null;
    const sumPerSide =
      ponderablePerSideSnaps.length > 0 && !hasIncompletePerSide
        ? Math.round(
            ponderablePerSideSnaps.reduce((acc, s) => acc + (s.recordedVolumeKg ?? 0), 0) * 10
          ) / 10
        : null;

    let valueText: string;
    const verifiedVolumeKg: number | null = sumKg;
    const verifiedVolumeKgPerSide: number | null = sumPerSide;
    let tone: HistoryVolumeTone = 'verified';
    let statusLabel: string | null = null;
    let ariaLabel: string;

    if (ponderableKgSnaps.length > 0 && ponderablePerSideSnaps.length > 0) {
      const kgPart = verifiedVolumeKg !== null ? `${formatVolumeNumber(verifiedVolumeKg)} kg` : '—';
      const perSidePart =
        verifiedVolumeKgPerSide !== null
          ? `${formatVolumeNumber(verifiedVolumeKgPerSide)} kg/lato`
          : '—';
      if (verifiedVolumeKg === null && verifiedVolumeKgPerSide === null) {
        valueText = '—';
        tone = 'caution';
        statusLabel = 'Dati set incompleti';
        ariaLabel = 'Volume non disponibile: dati set incompleti';
      } else if (verifiedVolumeKg === null || verifiedVolumeKgPerSide === null) {
        valueText = `${kgPart} + ${perSidePart}`;
        tone = 'caution';
        statusLabel = 'Volume parzialmente incompleto — dati set mancanti';
        ariaLabel = `Volume parzialmente incompleto (${valueText}) — dati set mancanti`;
      } else {
        valueText = `${kgPart} + ${perSidePart}`;
        ariaLabel = `Volume verificato: ${valueText}`;
      }
    } else if (ponderablePerSideSnaps.length > 0) {
      if (verifiedVolumeKgPerSide !== null) {
        valueText = `${formatVolumeNumber(verifiedVolumeKgPerSide)} kg/lato`;
        ariaLabel = `Volume verificato: ${valueText}`;
      } else {
        valueText = '—';
        tone = 'caution';
        statusLabel = 'Dati set incompleti';
        ariaLabel = 'Volume non disponibile: dati set incompleti';
      }
    } else {
      if (verifiedVolumeKg !== null) {
        valueText = `${formatVolumeNumber(verifiedVolumeKg)} kg`;
        ariaLabel = `Volume verificato: ${valueText}`;
      } else {
        valueText = '—';
        tone = 'caution';
        statusLabel = 'Dati set incompleti';
        ariaLabel = 'Volume non disponibile: dati set incompleti';
      }
    }

    const excludedParts: string[] = [];
    if (nonPonderableSnaps.length > 0) excludedParts.push(`${nonPonderableSnaps.length} non pond.`);
    if (unresolvedSnaps.length > 0) excludedParts.push(`${unresolvedSnaps.length} non ris.`);
    const mixedBlocksNote =
      excludedParts.length > 0 ? `Esclusi blocchi: ${excludedParts.join(', ')}` : null;

    return {
      snapshotStatus: 's1',
      kind: 's1_ponderable',
      tone,
      primaryMetricContext,
      verifiedVolumeKg,
      verifiedVolumeKgPerSide,
      unverifiedHistoricalVolumeUnknownUnit: null,
      valueText,
      compactText: valueText === '—' ? 'Vol —' : `Vol ${valueText}`,
      statusLabel,
      biometricsNote: buildBiometricsNoteFromSnapshots(allResolvedSnaps),
      mixedBlocksNote,
      ariaLabel,
      resolvedSnapshot: primarySnapshot
    };
  }

  if (nonPonderableSnaps.length > 0) {
    const firstNonPond = nonPonderableSnaps[0];
    const unitHint = getSemanticUnitLabel(firstNonPond.defaultUnit);
    const mixedBlocksNote =
      unresolvedSnaps.length > 0
        ? `Presente anche ${unresolvedSnaps.length} blocco non risolto`
        : null;

    return {
      snapshotStatus: 's1',
      kind: 's1_non_ponderable',
      tone: 'neutral',
      primaryMetricContext,
      verifiedVolumeKg: null,
      verifiedVolumeKgPerSide: null,
      unverifiedHistoricalVolumeUnknownUnit: null,
      valueText: '—',
      compactText: 'Vol —',
      statusLabel: 'Non ponderabile',
      biometricsNote: null,
      mixedBlocksNote,
      ariaLabel: `Volume non ponderabile (metrica in ${unitHint})`,
      resolvedSnapshot: primarySnapshot
    };
  }

  return {
    snapshotStatus: 's1',
    kind: 's1_unresolved',
    tone: 'caution',
    primaryMetricContext,
    verifiedVolumeKg: null,
    verifiedVolumeKgPerSide: null,
    unverifiedHistoricalVolumeUnknownUnit: null,
    valueText: '—',
    compactText: 'Vol —',
    statusLabel: 'Variante non risolta',
    biometricsNote: null,
    mixedBlocksNote: null,
    ariaLabel: 'Volume non disponibile: variante non risolta',
    resolvedSnapshot: primarySnapshot
  };
}

export function resolveManualEntryVolumePresentation(
  entry: VariantWeightHistoryEntry
): HistoryVolumePresentation {
  if (entry.manualSnapshot !== undefined) {
    if (!isValidExerciseSemanticSnapshot(entry.manualSnapshot)) {
      return buildS3Presentation();
    }
    return buildS1PresentationFromSnapshots([entry.manualSnapshot]);
  }
  return buildS2Presentation(entry);
}

export function resolveSessionBlocksVolumePresentation(
  blocks: ExerciseLogItem[],
  entry: VariantWeightHistoryEntry
): HistoryVolumePresentation {
  if (blocks.length === 0) {
    return buildS2Presentation(entry);
  }

  const executedBlocks = blocks.filter(b => (b.sets || []).some(s => s.completed === true));
  const inspectedBlocks = executedBlocks.length > 0 ? executedBlocks : blocks;

  const validSnapshots: ExerciseSemanticSnapshot[] = [];
  let hasS3Invalid = false;
  let hasS2Missing = false;

  for (const block of inspectedBlocks) {
    if (block.semanticSnapshot !== undefined) {
      if (isValidExerciseSemanticSnapshot(block.semanticSnapshot)) {
        validSnapshots.push(block.semanticSnapshot);
      } else {
        hasS3Invalid = true;
      }
    } else {
      hasS2Missing = true;
    }
  }

  if (hasS3Invalid) {
    return buildS3Presentation();
  }

  if (hasS2Missing) {
    const mixedNote =
      validSnapshots.length > 0
        ? 'Seduta con blocchi misti (alcuni privi di snapshot)'
        : null;
    return buildS2Presentation(entry, mixedNote);
  }

  return buildS1PresentationFromSnapshots(validSnapshots);
}

export function resolveHistoryEntryVolumePresentation(params: {
  entry: VariantWeightHistoryEntry;
  variantId?: string;
  sessionLogs?: WorkoutSessionLog[];
}): HistoryVolumePresentation {
  const { entry, variantId, sessionLogs } = params;

  if (entry.source === 'manual') {
    return resolveManualEntryVolumePresentation(entry);
  }

  if (entry.source === 'session') {
    if (!entry.sessionId || !variantId || !sessionLogs) {
      return buildS2Presentation(entry);
    }
    const matchedSession = sessionLogs.find(s => s.id === entry.sessionId);
    if (!matchedSession) {
      return buildS2Presentation(entry);
    }
    const matchingBlocks = (matchedSession.exerciseLogs || []).filter(
      b => b.variantId === variantId
    );
    if (matchingBlocks.length === 0) {
      return buildS2Presentation(entry);
    }
    return resolveSessionBlocksVolumePresentation(matchingBlocks, entry);
  }

  // Legacy or unspecified source: check if a manualSnapshot field was accidentally attached and corrupted
  if (entry.manualSnapshot !== undefined) {
    if (!isValidExerciseSemanticSnapshot(entry.manualSnapshot)) {
      return buildS3Presentation();
    }
    return buildS1PresentationFromSnapshots([entry.manualSnapshot]);
  }

  return buildS2Presentation(entry);
}

export function summarizeHistoryVolumeSemantics(
  presentations: HistoryVolumePresentation[]
): HistoryVolumeAggregationSummary {
  let verifiedVolumeKg = 0;
  let verifiedVolumeKgPerSide = 0;
  let unverifiedHistoricalVolumeUnknownUnit = 0;
  let s1PonderableCount = 0;
  let s1NonPonderableCount = 0;
  let s1UnresolvedCount = 0;
  let s2WithHistoricalVolumeCount = 0;
  let s2MissingCount = 0;
  let s3InvalidCount = 0;

  for (const p of presentations) {
    switch (p.kind) {
      case 's1_ponderable':
        s1PonderableCount++;
        if (p.verifiedVolumeKg !== null) {
          verifiedVolumeKg += p.verifiedVolumeKg;
        }
        if (p.verifiedVolumeKgPerSide !== null) {
          verifiedVolumeKgPerSide += p.verifiedVolumeKgPerSide;
        }
        break;
      case 's1_non_ponderable':
        s1NonPonderableCount++;
        break;
      case 's1_unresolved':
        s1UnresolvedCount++;
        break;
      case 's2_unverified_volume':
        s2WithHistoricalVolumeCount++;
        if (p.unverifiedHistoricalVolumeUnknownUnit !== null) {
          unverifiedHistoricalVolumeUnknownUnit += p.unverifiedHistoricalVolumeUnknownUnit;
        }
        break;
      case 's2_unverified_missing':
        s2MissingCount++;
        break;
      case 's3_invalid':
        s3InvalidCount++;
        break;
    }
  }

  return {
    verifiedVolumeKg: Math.round(verifiedVolumeKg * 10) / 10,
    verifiedVolumeKgPerSide: Math.round(verifiedVolumeKgPerSide * 10) / 10,
    unverifiedHistoricalVolumeUnknownUnit:
      Math.round(unverifiedHistoricalVolumeUnknownUnit * 10) / 10,
    s1PonderableCount,
    s1NonPonderableCount,
    s1UnresolvedCount,
    s2WithHistoricalVolumeCount,
    s2MissingCount,
    s3InvalidCount
  };
}
