import React, { useState, useMemo, useRef, useEffect } from 'react';
import { useWorkout } from '../context/WorkoutContext';
import { useTabSectionState } from '../context/TabUiStateContext';
import { useToast } from '../context/ToastContext';
import {
  ExerciseCategory,
  ExerciseLogItem,
  ExerciseVariant,
  ExerciseVariantStats,
  ResolvedExerciseSemanticSnapshot,
  UnresolvedExerciseSemanticSnapshot,
  VariantWeightHistoryEntry,
  WorkoutSessionLog
} from '../types/workout';
import type { ValidatedBackupPayload } from '../utils/backupService';
import { FilterChipsBar } from './ui/FilterChipsBar';
import { ConfirmDialog } from './ui/ConfirmDialog';
import { ModalCloseButton, ModalShell } from './ui/ModalShell';
import { formatMetconMovementMeta } from '../utils/metconTiming';
import {
  buildMetconResultPresentation,
  type MetconDisplayStatusTone
} from '../utils/metconResultPresentation';
import {
  ExerciseTypeFilterOption,
  generateWorkoutStatisticsPdf,
  getIntervalMetconStationMetrics,
  isExecutedCardioLog,
  isExecutedMetconLog,
  matchesExerciseTypeFilterSnapshotOnly,
  resolveSessionCaloriesKcal
} from '../utils/pdfExport';
import {
  classifyExerciseSemantics,
  ExerciseUnitLabel,
  getSemanticUnitLabel,
  isDynamicBodyweightStrengthName,
  resolveVariantForSemantics
} from '../utils/exerciseSemantics';
import {
  HistoryVolumePresentation,
  HistoryVolumeAggregationSummary,
  resolveSessionBlocksVolumePresentation,
  summarizeHistoryVolumeSemantics
} from '../utils/volumePresentation';
import { isValidExerciseSemanticSnapshot } from '../utils/weightStats';
import {
  formatLocalMonthYearGroup,
  formatLocalSessionCardDate,
  formatLocalSessionLongDate,
  getSessionTimestampMs,
  isTimestampInTimeWindow,
  resolveTimeWindowStartMs,
  sortSessionsChronoDesc,
  TimeFilterOption
} from '../utils/temporal';
import {
  HEART_RATE_ZONES,
  getRealHeartRateSessionMetrics
} from '../utils/heartRateZones';
import {
  Dumbbell,
  Flame,
  Download,
  Upload,
  Trash2,
  ChevronDown,
  Activity,
  RotateCcw,
  FileText,
  Loader2,
  AlertTriangle,
  Heart,
  SlidersHorizontal,
  X,
  CheckCircle2,
  FileUp
} from 'lucide-react';

const TIME_OPTIONS: { id: TimeFilterOption; label: string; longLabel: string }[] = [
  { id: 'all', label: 'Tutto', longLabel: 'Tutto lo storico' },
  { id: '7d', label: '7g', longLabel: 'Ultimi 7 giorni' },
  { id: '30d', label: '30g', longLabel: 'Ultimi 30 giorni' },
  { id: '90d', label: '90g', longLabel: 'Ultimi 90 giorni' },
  { id: 'year', label: '1A', longLabel: 'Ultimo anno' }
];

const TYPE_OPTIONS: { id: ExerciseTypeFilterOption; label: string }[] = [
  { id: 'all', label: 'Tutti' },
  { id: 'corpo_libero', label: 'Corpo libero' },
  { id: 'fondamentale', label: 'Fondamentali' },
  { id: 'metabolico', label: 'Metabolici' },
  { id: 'braccia', label: 'Braccia' },
  { id: 'core', label: 'Core' },
  { id: 'accessorio', label: 'Accessorio' },
  { id: 'funzionale', label: 'Funzionali' },
  { id: 'cardio', label: 'Cardio' }
];

const CATEGORY_LABELS: Record<ExerciseCategory, string> = {
  fondamentale: 'Fondamentale',
  metabolico: 'Metabolico',
  braccia: 'Braccia',
  core: 'Core',
  funzionale: 'Funzionale',
  cardio: 'Cardio',
  accessorio: 'Accessorio'
};

const CARDIO_EQUIPMENT_LABELS: Record<string, string> = {
  vogatore: 'Vogatore Concept2',
  air_bike: 'Air Bike',
  skierg: 'SkiErg Concept2',
  tapis_roulant: 'Tapis Roulant / Corsa',
  cyclette: 'Cyclette / Spin Bike',
  corda: 'Salto con la Corda',
  ellittica: 'Ellittica',
  cardio_libero: 'Cardio Libero'
};

const formatSecsToDuration = (seconds: number): string => {
  if (!seconds || seconds <= 0) return '0m';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  if (mins >= 60) {
    const hours = Math.floor(mins / 60);
    const remainingMins = mins % 60;
    return `${hours}h ${remainingMins}m`;
  }
  if (mins === 0) return `${secs}s`;
  return secs > 0 ? `${mins}m ${secs < 10 ? '0' : ''}${secs}s` : `${mins}m`;
};

const formatCompactZoneTime = (seconds: number): string => {
  if (!seconds || seconds <= 0) return '0s';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  if (mins === 0) return `${secs}s`;
  return secs > 0 ? `${mins}m${secs < 10 ? '0' : ''}${secs}s` : `${mins}m`;
};

const METCON_STATUS_TEXT_CLASSES: Record<MetconDisplayStatusTone, string> = {
  success: 'text-emerald-400',
  info: 'text-sky-300',
  warning: 'text-amber-400',
  neutral: 'text-zinc-400'
};

export const WorkoutHistoryView: React.FC = () => {
  const {
    sessionLogs,
    variants,
    variantWeights,
    deleteSessionLog,
    createBackupExport,
    prepareBackupImport,
    commitBackupImport,
    prsResetAt,
    userProfile
  } = useWorkout();

  const [tabUiState, setTabUiState] = useTabSectionState('storico');
  const { showToast } = useToast();
  const {
    activeSubTab,
    timeFilter,
    exerciseTypeFilter,
    showFiltersPanel,
    showAllRanked,
    expandedLogId
  } = tabUiState;
  const setActiveSubTab = (next: 'sedute' | 'statistiche') =>
    setTabUiState({ activeSubTab: next });
  const setTimeFilter = (next: TimeFilterOption) =>
    setTabUiState({ timeFilter: next });
  const setExerciseTypeFilter = (next: ExerciseTypeFilterOption) =>
    setTabUiState({ exerciseTypeFilter: next });
  const setShowFiltersPanel = (updater: boolean | ((prev: boolean) => boolean)) =>
    setTabUiState(prev => ({
      showFiltersPanel: typeof updater === 'function' ? updater(prev.showFiltersPanel) : updater
    }));
  const setShowAllRanked = (updater: boolean | ((prev: boolean) => boolean)) =>
    setTabUiState(prev => ({
      showAllRanked: typeof updater === 'function' ? updater(prev.showAllRanked) : updater
    }));
  const setExpandedLogId = (next: string | null) =>
    setTabUiState({ expandedLogId: next });

  // Modals state
  const [showExportModal, setShowExportModal] = useState(false);
  const [importJsonText, setImportJsonText] = useState('');
  const [selectedBackupFileName, setSelectedBackupFileName] = useState<string | null>(null);
  const [pendingImport, setPendingImport] = useState<ValidatedBackupPayload | null>(null);
  const [exportStatus, setExportStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [importStatus, setImportStatus] = useState<{
    tone: 'success' | 'error' | 'warning' | 'critical';
    text: string;
  } | null>(null);
  const backupFileInputRef = useRef<HTMLInputElement | null>(null);
  const importCloseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [sessionToDelete, setSessionToDelete] = useState<WorkoutSessionLog | null>(null);

  const clearImportCloseTimer = () => {
    if (importCloseTimerRef.current !== null) {
      clearTimeout(importCloseTimerRef.current);
      importCloseTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      clearImportCloseTimer();
    };
  }, []);

  const closeBackupModal = () => {
    clearImportCloseTimer();
    setShowExportModal(false);
    setPendingImport(null);
    setImportStatus(null);
    setExportStatus(null);
    setSelectedBackupFileName(null);
  };

  const handleExport = () => {
    setExportStatus(null);
    const result = createBackupExport();
    if (!result.ok) {
      setExportStatus({ ok: false, text: result.error });
      return;
    }

    try {
      const blob = new Blob([result.json], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = result.filename;
      link.click();
      URL.revokeObjectURL(url);
      setExportStatus({
        ok: true,
        text: `Backup v${result.summary.schemaVersion} pronto: ${result.filename}`
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Errore download file.';
      setExportStatus({ ok: false, text: `Esportazione non completata: ${msg}` });
    }
  };

  const verifyBackupText = (rawText: string) => {
    const check = prepareBackupImport(rawText);
    if (!check.ok) {
      setPendingImport(null);
      setImportStatus({ tone: 'error', text: check.error });
      return;
    }
    setPendingImport(check.payload);
    setImportStatus(
      check.payload.warnings.length > 0
        ? { tone: 'warning', text: check.payload.warnings[0] }
        : null
    );
  };

  const handleBackupFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setSelectedBackupFileName(file.name);
    try {
      const content = await file.text();
      setImportJsonText(content);
      verifyBackupText(content);
    } catch {
      setPendingImport(null);
      setImportStatus({
        tone: 'error',
        text: `Impossibile leggere il file "${file.name}".`
      });
    }
  };

  const handleVerifyBackup = () => {
    verifyBackupText(importJsonText);
  };

  const handleConfirmImport = () => {
    if (!pendingImport) return;
    clearImportCloseTimer();
    const outcome = commitBackupImport(pendingImport);
    if (outcome.ok) {
      setPendingImport(null);
      setImportJsonText('');
      setSelectedBackupFileName(null);
      setImportStatus({
        tone: 'success',
        text: 'Backup ripristinato con successo: dati e stato app aggiornati.'
      });
      importCloseTimerRef.current = setTimeout(() => {
        importCloseTimerRef.current = null;
        setImportStatus(null);
        setShowExportModal(false);
      }, 1500);
      return;
    }

    setPendingImport(null);
    setImportStatus({
      tone: outcome.rolledBack ? 'warning' : 'critical',
      text: outcome.error
    });
  };

  type ExerciseBlockSemanticState =
    | { status: 's1_resolved'; snapshot: ResolvedExerciseSemanticSnapshot }
    | { status: 's1_unresolved'; snapshot: UnresolvedExerciseSemanticSnapshot }
    | { status: 's2' }
    | { status: 's3' };

  const classifyExerciseBlockSemantics = (
    ex: ExerciseLogItem
  ): ExerciseBlockSemanticState => {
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
  };

  const findMatchingSessionHistoryEntry = (
    variantId: string,
    sessionId: string
  ): VariantWeightHistoryEntry | undefined => {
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
  };

  const buildFallbackSessionHistoryEntry = (
    session: WorkoutSessionLog
  ): VariantWeightHistoryEntry => ({
    date: session.date,
    sessionId: session.id,
    source: 'session',
    sets: [],
    maxWeight: 0,
    volumeKg: 0
  });

  const resolveSingleBlockVolumePresentation = (
    session: WorkoutSessionLog,
    ex: ExerciseLogItem,
    attributedS2VariantIds: Set<string>
  ): HistoryVolumePresentation => {
    const blockState = classifyExerciseBlockSemantics(ex);
    const fallbackEntry = buildFallbackSessionHistoryEntry(session);

    if (blockState.status === 's2' && ex.variantId && !attributedS2VariantIds.has(ex.variantId)) {
      const matchedEntry = findMatchingSessionHistoryEntry(ex.variantId, session.id);
      if (matchedEntry) {
        attributedS2VariantIds.add(ex.variantId);
        return resolveSessionBlocksVolumePresentation([ex], matchedEntry);
      }
    }

    return resolveSessionBlocksVolumePresentation([ex], fallbackEntry);
  };

  const resolveSessionVolumeSummary = (
    session: WorkoutSessionLog
  ): {
    summary: HistoryVolumeAggregationSummary;
    byBlockIndex: Map<number, HistoryVolumePresentation>;
  } => {
    const byBlockIndex = new Map<number, HistoryVolumePresentation>();
    const presentations: HistoryVolumePresentation[] = [];
    const attributedS2VariantIds = new Set<string>();

    (session.exerciseLogs || []).forEach((ex, idx) => {
      const hasCompleted = (ex.sets || []).some(s => s.completed);
      if (!hasCompleted) return;

      const pres = resolveSingleBlockVolumePresentation(
        session,
        ex,
        attributedS2VariantIds
      );
      byBlockIndex.set(idx, pres);
      presentations.push(pres);
    });

    return {
      summary: summarizeHistoryVolumeSemantics(presentations),
      byBlockIndex
    };
  };

  // Single shared temporal window calculation for both Diario and PDF (F1 / D1 / D2)
  const timeWindowInfo = useMemo(() => {
    const referenceNowMs = Date.now();
    const windowStartMs = resolveTimeWindowStartMs(timeFilter, referenceNowMs);
    return { referenceNowMs, windowStartMs };
  }, [sessionLogs, timeFilter]);

  // Sessions filtered by canonical timestamp window and sorted deterministically (newest first)
  const timeFilteredSessions = useMemo(() => {
    const filtered = sessionLogs.filter(s =>
      isTimestampInTimeWindow(getSessionTimestampMs(s), timeWindowInfo.windowStartMs)
    );
    return sortSessionsChronoDesc(filtered);
  }, [sessionLogs, timeWindowInfo]);

  // Sessions filtered by both time and activity type for the Diary view and Statistics
  const displayedSessions = useMemo(() => {
    if (exerciseTypeFilter === 'all') return timeFilteredSessions;
    return timeFilteredSessions.filter(s => {
      if (exerciseTypeFilter === 'corpo_libero') {
        const hasBwExercise = s.exerciseLogs.some(
          ex =>
            ex.sets.some(set => set.completed) &&
            matchesExerciseTypeFilterSnapshotOnly(ex, 'corpo_libero')
        );
        const hasBwMetcon =
          isExecutedMetconLog(s.metconLog) &&
          (s.metconLog.movements?.some(m => {
            const matched = resolveVariantForSemantics(undefined, m.name, variants);
            return matched
              ? classifyExerciseSemantics(matched).isDynamicBodyweightStrength
              : isDynamicBodyweightStrengthName(m.name);
          }) ?? false);
        return hasBwExercise || hasBwMetcon;
      }
      if (exerciseTypeFilter === 'cardio') {
        return (
          isExecutedCardioLog(s.cardioLog) ||
          s.exerciseLogs.some(
            ex =>
              ex.sets.some(set => set.completed) &&
              matchesExerciseTypeFilterSnapshotOnly(ex, 'cardio')
          )
        );
      }
      if (exerciseTypeFilter === 'funzionale') {
        return (
          isExecutedMetconLog(s.metconLog) ||
          s.exerciseLogs.some(
            ex =>
              ex.sets.some(set => set.completed) &&
              matchesExerciseTypeFilterSnapshotOnly(ex, 'funzionale')
          )
        );
      }
      return s.exerciseLogs.some(
        ex =>
          ex.sets.some(set => set.completed) &&
          matchesExerciseTypeFilterSnapshotOnly(ex, exerciseTypeFilter)
      );
    });
  }, [timeFilteredSessions, exerciseTypeFilter, variants]);

  // Group displayed sessions by LOCAL Month & Year derived from canonical timestamp (D1 / D3)
  const groupedSessions = useMemo(() => {
    const groups: { key: string; label: string; sessions: WorkoutSessionLog[] }[] = [];
    const groupMap = new Map<string, { key: string; label: string; sessions: WorkoutSessionLog[] }>();

    displayedSessions.forEach(log => {
      const { key, label } = formatLocalMonthYearGroup(getSessionTimestampMs(log));

      let group = groupMap.get(key);
      if (!group) {
        group = { key, label, sessions: [] };
        groupMap.set(key, group);
        groups.push(group);
      }
      group.sessions.push(log);
    });

    return groups;
  }, [displayedSessions]);

  type ExerciseAggregateBucket = {
    aggregateKey: string;
    group: 'weighted_kg' | 'weighted_kg_lato' | 'non_ponderable' | 'unverified';
    semanticStatus: 's1_resolved' | 's1_unresolved' | 's2' | 's3';
    variantName: string;
    category?: ExerciseCategory;
    metricKind?: ResolvedExerciseSemanticSnapshot['metricKind'];
    defaultUnit?: ExerciseVariant['defaultUnit'];
    unitLabel?: ExerciseUnitLabel;
    isDynamicBodyweightStrength: boolean;
    snapshotBiometricsNote: string | null;
    verifiedVolumeKg: number | null;
    verifiedVolumeKgPerSide: number | null;
    hasIncompleteVolume: boolean;
    unverifiedHistoricalVolumeUnknownUnit: number;
    totalMetricAmount: number | null;
    completedSets: number;
    totalReps: number | null;
    maxDurationOrReps: number | null;
    maxExternalWeight: number | null;
    hasIncompleteMetricAmount: boolean;
    hasIncompleteReps: boolean;
    hasIncompleteWeights: boolean;
  };

  const toFiniteNumber = (value: unknown): number | null =>
    typeof value === 'number' && Number.isFinite(value) ? value : null;

  // Aggregated statistics (aligned with displayedSessions, strictly snapshot-first)
  const filteredStats = useMemo(() => {
    let totalSetsCompleted = 0;
    let totalActualRestSec = 0;
    let totalRestPeriodsCount = 0;
    let totalDurationSec = 0;
    let totalCardioMin = 0;
    let totalCardioKcal = 0;
    let totalCardioMeters = 0;
    let cardioSessionsCount = 0;
    let totalEstimatedKcal = 0;
    let totalMetconRounds = 0;
    let metconSessionsCount = 0;
    let intervalMetconSessionsCount = 0;
    let intervalStationsCompleted = 0;
    let intervalStationsTotal = 0;
    let hrSessionsCount = 0;
    let totalHrSum = 0;
    let overallMaxBpm = 0;

    const allSessionPresentations: HistoryVolumePresentation[] = [];
    const exerciseAggregates: Record<string, ExerciseAggregateBucket> = {};

    const includeCardioContrib =
      exerciseTypeFilter === 'all' || exerciseTypeFilter === 'cardio';
    const includeMetconContrib =
      exerciseTypeFilter === 'all' || exerciseTypeFilter === 'funzionale';

    displayedSessions.forEach(s => {
      totalDurationSec += s.durationSec || 0;
      totalActualRestSec += s.totalActualRestSec || 0;
      totalRestPeriodsCount += s.restPeriods?.length || 0;
      const sessionKcal = resolveSessionCaloriesKcal(s, variants, userProfile);
      totalEstimatedKcal += sessionKcal;

      const realHrMetrics = getRealHeartRateSessionMetrics(s.heartRateData);
      if (realHrMetrics && realHrMetrics.avgBpm > 0) {
        hrSessionsCount++;
        totalHrSum += realHrMetrics.avgBpm;
        overallMaxBpm = Math.max(overallMaxBpm, realHrMetrics.maxBpm || 0);
      }

      const hasExecutedCardio = isExecutedCardioLog(s.cardioLog);
      const hasExecutedMetcon = isExecutedMetconLog(s.metconLog);
      const isPureCardioSession =
        s.exerciseLogs.length === 0 && hasExecutedCardio && !hasExecutedMetcon;

      if (includeCardioContrib && hasExecutedCardio && s.cardioLog) {
        cardioSessionsCount++;
        totalCardioMin += s.cardioLog.durationMin || 0;
        totalCardioKcal += isPureCardioSession
          ? sessionKcal
          : (s.cardioLog.caloriesKcal || 0);
        totalCardioMeters += s.cardioLog.distanceMeters || 0;
      }

      if (includeMetconContrib && hasExecutedMetcon && s.metconLog) {
        metconSessionsCount++;
        if (s.metconLog.type === 'interval') {
          intervalMetconSessionsCount++;
          const intervalMetrics = getIntervalMetconStationMetrics(s.metconLog);
          if (intervalMetrics) {
            intervalStationsCompleted += intervalMetrics.completedCount;
            intervalStationsTotal += intervalMetrics.totalCount;
          }
        } else {
          totalMetconRounds += s.metconLog.roundsCompleted || 0;
        }
      }

      const matchingBlocks = s.exerciseLogs.filter(
        ex =>
          ex.sets.some(set => set.completed) &&
          matchesExerciseTypeFilterSnapshotOnly(ex, exerciseTypeFilter)
      );

      // Track S2 historical volume attribution once per (sessionId, variantId) while resolving each block independently
      const attributedS2VariantIds = new Set<string>();

      matchingBlocks.forEach(ex => {
        const completedSets = ex.sets.filter(set => set.completed);
        if (completedSets.length === 0) return;
        totalSetsCompleted += completedSets.length;

        const pres = resolveSingleBlockVolumePresentation(
          s,
          ex,
          attributedS2VariantIds
        );
        allSessionPresentations.push(pres);

        const blockState = classifyExerciseBlockSemantics(ex);
        let aggregateKey: string;
        let group: ExerciseAggregateBucket['group'];
        const semanticStatus: ExerciseAggregateBucket['semanticStatus'] = blockState.status;

        if (blockState.status === 's1_resolved') {
          const snap = blockState.snapshot;
          const isPerSide =
            snap.volumeSemantics === 'ponderable' &&
            (snap.metricKind === 'weighted_per_side' || snap.defaultUnit === 'kg_lato');
          const isWeightedKg = snap.volumeSemantics === 'ponderable' && !isPerSide;
          group = isWeightedKg
            ? 'weighted_kg'
            : isPerSide
            ? 'weighted_kg_lato'
            : 'non_ponderable';

          const categoryKey = snap.category ?? 'none';
          const bwKey = snap.isDynamicBodyweightStrength ? 'bw' : 'ext';
          aggregateKey = `s1:${ex.variantId || snap.resolvedVariantId || ex.variantName}:${snap.volumeSemantics}:${snap.metricKind}:${snap.defaultUnit}:${bwKey}:${categoryKey}`;

          const bioNote =
            snap.isDynamicBodyweightStrength &&
            typeof snap.bodyweightKgUsed === 'number' &&
            Number.isFinite(snap.bodyweightKgUsed)
              ? `Profilo ${snap.bodyweightKgUsed} kg${
                  typeof snap.heightCmUsed === 'number' && Number.isFinite(snap.heightCmUsed)
                    ? ` · ${snap.heightCmUsed} cm`
                    : ''
                }`
              : null;

          if (!exerciseAggregates[aggregateKey]) {
            exerciseAggregates[aggregateKey] = {
              aggregateKey,
              group,
              semanticStatus,
              variantName: ex.variantName,
              category: snap.category,
              metricKind: snap.metricKind,
              defaultUnit: snap.defaultUnit,
              unitLabel: getSemanticUnitLabel(snap.defaultUnit),
              isDynamicBodyweightStrength: snap.isDynamicBodyweightStrength,
              snapshotBiometricsNote: bioNote,
              verifiedVolumeKg: 0,
              verifiedVolumeKgPerSide: 0,
              hasIncompleteVolume: false,
              unverifiedHistoricalVolumeUnknownUnit: 0,
              totalMetricAmount: null,
              completedSets: 0,
              totalReps: null,
              maxDurationOrReps: null,
              maxExternalWeight: null,
              hasIncompleteMetricAmount: false,
              hasIncompleteReps: false,
              hasIncompleteWeights: false
            };
          }

          const agg = exerciseAggregates[aggregateKey];
          if (agg.snapshotBiometricsNote !== null && bioNote !== agg.snapshotBiometricsNote) {
            agg.snapshotBiometricsNote = 'Profili storici multipli';
          }
          const recordedVol =
            snap.hasIncompleteVolumeData === true ? null : toFiniteNumber(snap.recordedVolumeKg);
          if (isWeightedKg) {
            if (recordedVol !== null && !agg.hasIncompleteVolume) {
              agg.verifiedVolumeKg =
                Math.round(((agg.verifiedVolumeKg ?? 0) + recordedVol) * 10) / 10;
            } else {
              agg.hasIncompleteVolume = true;
              agg.verifiedVolumeKg = null;
            }
          } else if (isPerSide) {
            if (recordedVol !== null && !agg.hasIncompleteVolume) {
              agg.verifiedVolumeKgPerSide =
                Math.round(((agg.verifiedVolumeKgPerSide ?? 0) + recordedVol) * 10) / 10;
            } else {
              agg.hasIncompleteVolume = true;
              agg.verifiedVolumeKgPerSide = null;
            }
          }

          completedSets.forEach(set => {
            const weightVal = toFiniteNumber(set.actualWeight);
            const repsVal = toFiniteNumber(set.actualReps);
            agg.completedSets++;

            if (snap.defaultUnit === 'calorie' || snap.defaultUnit === 'metri') {
              if (weightVal !== null && repsVal !== null && !agg.hasIncompleteMetricAmount) {
                agg.totalMetricAmount = (agg.totalMetricAmount ?? 0) + weightVal * repsVal;
              } else {
                agg.hasIncompleteMetricAmount = true;
                agg.totalMetricAmount = null;
              }
            }

            if (repsVal !== null && !agg.hasIncompleteReps) {
              agg.totalReps = (agg.totalReps ?? 0) + repsVal;
              agg.maxDurationOrReps =
                agg.maxDurationOrReps === null
                  ? repsVal
                  : Math.max(agg.maxDurationOrReps, repsVal);
            } else {
              agg.hasIncompleteReps = true;
              agg.totalReps = null;
              agg.maxDurationOrReps = null;
            }

            if (weightVal !== null && !agg.hasIncompleteWeights) {
              agg.maxExternalWeight =
                agg.maxExternalWeight === null
                  ? weightVal
                  : Math.max(agg.maxExternalWeight, weightVal);
            } else {
              agg.hasIncompleteWeights = true;
              agg.maxExternalWeight = null;
            }
          });
        } else {
          group = 'unverified';
          aggregateKey = `${blockState.status}:${ex.variantId || ex.variantName}`;
          if (!exerciseAggregates[aggregateKey]) {
            exerciseAggregates[aggregateKey] = {
              aggregateKey,
              group,
              semanticStatus,
              variantName: ex.variantName,
              isDynamicBodyweightStrength: false,
              snapshotBiometricsNote: null,
              verifiedVolumeKg: 0,
              verifiedVolumeKgPerSide: 0,
              hasIncompleteVolume: false,
              unverifiedHistoricalVolumeUnknownUnit: 0,
              totalMetricAmount: null,
              completedSets: 0,
              totalReps: null,
              maxDurationOrReps: null,
              maxExternalWeight: null,
              hasIncompleteMetricAmount: false,
              hasIncompleteReps: false,
              hasIncompleteWeights: false
            };
          }
          const agg = exerciseAggregates[aggregateKey];
          if (
            blockState.status === 's2' &&
            pres.kind === 's2_unverified_volume' &&
            pres.unverifiedHistoricalVolumeUnknownUnit !== null
          ) {
            agg.unverifiedHistoricalVolumeUnknownUnit =
              Math.round(
                (agg.unverifiedHistoricalVolumeUnknownUnit +
                  pres.unverifiedHistoricalVolumeUnknownUnit) *
                  10
              ) / 10;
          }
          completedSets.forEach(set => {
            const weightVal = toFiniteNumber(set.actualWeight);
            const repsVal = toFiniteNumber(set.actualReps);
            agg.completedSets++;

            if (repsVal !== null && !agg.hasIncompleteReps) {
              agg.totalReps = (agg.totalReps ?? 0) + repsVal;
              agg.maxDurationOrReps =
                agg.maxDurationOrReps === null
                  ? repsVal
                  : Math.max(agg.maxDurationOrReps, repsVal);
            } else {
              agg.hasIncompleteReps = true;
              agg.totalReps = null;
              agg.maxDurationOrReps = null;
            }

            if (weightVal !== null && !agg.hasIncompleteWeights) {
              agg.maxExternalWeight =
                agg.maxExternalWeight === null
                  ? weightVal
                  : Math.max(agg.maxExternalWeight, weightVal);
            } else {
              agg.hasIncompleteWeights = true;
              agg.maxExternalWeight = null;
            }
          });
        }
      });
    });

    const volumeSummary = summarizeHistoryVolumeSemantics(allSessionPresentations);
    const hasIncompletePonderableData = allSessionPresentations.some(
      p =>
        p.kind === 's1_ponderable' &&
        (p.statusLabel === 'Dati set incompleti' ||
          p.statusLabel === 'Volume parzialmente incompleto — dati set mancanti')
    );
    const hasCompletePonderableBlock = allSessionPresentations.some(
      p =>
        p.kind === 's1_ponderable' &&
        (p.verifiedVolumeKg !== null || p.verifiedVolumeKgPerSide !== null)
    );

    const avgRestSec =
      totalRestPeriodsCount > 0 ? Math.round(totalActualRestSec / totalRestPeriodsCount) : 0;
    const avgHrOverall = hrSessionsCount > 0 ? Math.round(totalHrSum / hrSessionsCount) : 0;
    const avgDurationMin =
      displayedSessions.length > 0
        ? Math.round(totalDurationSec / displayedSessions.length / 60)
        : 0;

    const allBuckets = Object.values(exerciseAggregates);
    const rankedWeightedKg = allBuckets
      .filter(b => b.group === 'weighted_kg')
      .sort(
        (a, b) =>
          (b.verifiedVolumeKg ?? -1) - (a.verifiedVolumeKg ?? -1) ||
          b.completedSets - a.completedSets
      );
    const rankedWeightedKgPerSide = allBuckets
      .filter(b => b.group === 'weighted_kg_lato')
      .sort(
        (a, b) =>
          (b.verifiedVolumeKgPerSide ?? -1) - (a.verifiedVolumeKgPerSide ?? -1) ||
          b.completedSets - a.completedSets
      );
    const nonPonderableExercises = allBuckets
      .filter(b => b.group === 'non_ponderable')
      .sort(
        (a, b) =>
          b.completedSets - a.completedSets || (b.totalReps ?? -1) - (a.totalReps ?? -1)
      );
    const unverifiedExercises = allBuckets
      .filter(b => b.group === 'unverified')
      .sort((a, b) => b.completedSets - a.completedSets);

    const totalExerciseBucketsCount =
      rankedWeightedKg.length +
      rankedWeightedKgPerSide.length +
      nonPonderableExercises.length +
      unverifiedExercises.length;

    return {
      sessionsCount: displayedSessions.length,
      volumeSummary,
      hasIncompletePonderableData,
      hasCompletePonderableBlock,
      totalSetsCompleted,
      totalActualRestSec,
      avgRestSec,
      totalRestPeriodsCount,
      totalDurationSec,
      avgDurationMin,
      totalCardioMin,
      totalCardioKcal,
      totalCardioMeters,
      cardioSessionsCount,
      totalEstimatedKcal,
      totalMetconRounds,
      metconSessionsCount,
      intervalMetconSessionsCount,
      intervalStationsCompleted,
      intervalStationsTotal,
      hrSessionsCount,
      avgHrOverall,
      overallMaxBpm,
      rankedWeightedKg,
      rankedWeightedKgPerSide,
      nonPonderableExercises,
      unverifiedExercises,
      totalExerciseBucketsCount
    };
  }, [displayedSessions, exerciseTypeFilter, variants, variantWeights, userProfile]);

  const hasActiveFilters = timeFilter !== 'all' || exerciseTypeFilter !== 'all';
  const activeTimeLabel =
    TIME_OPTIONS.find(t => t.id === timeFilter)?.longLabel || 'Tutto lo storico';
  const activeTypeLabel = TYPE_OPTIONS.find(t => t.id === exerciseTypeFilter)?.label || 'Tutti';

  const resetFilters = () => {
    setTabUiState({ timeFilter: 'all', exerciseTypeFilter: 'all' });
  };

  const handleExportPdf = async () => {
    if (displayedSessions.length === 0) return;
    try {
      setIsExportingPdf(true);
      await generateWorkoutStatisticsPdf({
        sessionLogs: displayedSessions,
        allSessionIds: sessionLogs.map(s => s.id).filter(Boolean),
        variants,
        variantWeights,
        userProfile,
        exerciseTypeFilter,
        timeFilter,
        timeWindowStartMs: timeWindowInfo.windowStartMs,
        referenceNowMs: timeWindowInfo.referenceNowMs,
        prsResetAt,
        timeFilterLabel: activeTimeLabel,
        exerciseTypeFilterLabel:
          exerciseTypeFilter === 'all' ? 'Tutti gli esercizi' : activeTypeLabel.toUpperCase(),
        athleteName: 'Atleta IronTrack'
      });
    } catch (e) {
      console.error('Errore durante esportazione PDF:', e);
    } finally {
      setIsExportingPdf(false);
    }
  };

  const exerciseSections = useMemo(() => {
    const sections: {
      id: string;
      title: string;
      items: ExerciseAggregateBucket[];
    }[] = [];
    if (filteredStats.rankedWeightedKg.length > 0) {
      sections.push({
        id: 'weighted_kg',
        title: 'Classifica Volume (kg)',
        items: filteredStats.rankedWeightedKg
      });
    }
    if (filteredStats.rankedWeightedKgPerSide.length > 0) {
      sections.push({
        id: 'weighted_kg_lato',
        title: 'Classifica Volume per lato (kg/lato)',
        items: filteredStats.rankedWeightedKgPerSide
      });
    }
    if (filteredStats.nonPonderableExercises.length > 0) {
      sections.push({
        id: 'non_ponderable',
        title: 'Altre Metriche Verificate (S1)',
        items: filteredStats.nonPonderableExercises
      });
    }
    if (filteredStats.unverifiedExercises.length > 0) {
      sections.push({
        id: 'unverified',
        title: 'Storico Non Verificato (S2 / S3 / Non risolti)',
        items: filteredStats.unverifiedExercises
      });
    }

    if (showAllRanked || filteredStats.totalExerciseBucketsCount <= 10) {
      return sections;
    }

    let remaining = 10;
    const limited: typeof sections = [];
    for (const sec of sections) {
      if (remaining <= 0) break;
      const slice = sec.items.slice(0, remaining);
      if (slice.length > 0) {
        limited.push({ ...sec, items: slice });
        remaining -= slice.length;
      }
    }
    return limited;
  }, [filteredStats, showAllRanked]);

  return (
    <div className="space-y-5 pb-28 pt-4 px-4 max-w-lg mx-auto">
      {/* Editorial Unboxed Page Header */}
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight text-white">Storico Sedute</h1>
          <p className="text-xs text-zinc-500 mt-0.5 tabular-nums">
            {sessionLogs.length === 0
              ? 'Nessuna seduta registrata'
              : sessionLogs.length === 1
              ? '1 seduta salvata'
              : `${sessionLogs.length} sedute salvate`}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleExportPdf}
            disabled={isExportingPdf || displayedSessions.length === 0}
            className="min-h-[44px] h-11 px-3.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 disabled:opacity-40 text-xs font-medium text-zinc-200 flex items-center gap-1.5 border border-zinc-800 transition-colors"
            title="Esporta report PDF"
          >
            {isExportingPdf ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-400" />
            ) : (
              <FileText className="w-3.5 h-3.5 text-emerald-400" />
            )}
            <span>PDF</span>
          </button>

          <button
            type="button"
            onClick={() => setShowExportModal(true)}
            className="min-h-[44px] h-11 px-3.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-xs font-medium text-zinc-300 flex items-center gap-1.5 border border-zinc-800 transition-colors"
            title="Backup e ripristino dati"
          >
            <Download className="w-3.5 h-3.5 text-zinc-400" />
            <span>Backup</span>
          </button>
        </div>
      </header>

      {/* Primary View Switcher + Compact Filter Toolbar */}
      <div className="space-y-3">
        <div className="grid grid-cols-2 bg-zinc-900/90 p-1 rounded-2xl border border-zinc-800/80">
          <button
            type="button"
            aria-pressed={activeSubTab === 'sedute'}
            onClick={() => setActiveSubTab('sedute')}
            className={`min-h-[44px] py-2 text-xs font-semibold rounded-xl transition-all tabular-nums ${
              activeSubTab === 'sedute'
                ? 'bg-emerald-500 text-zinc-950 shadow-sm'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            Diario ({displayedSessions.length})
          </button>
          <button
            type="button"
            aria-pressed={activeSubTab === 'statistiche'}
            onClick={() => setActiveSubTab('statistiche')}
            className={`min-h-[44px] py-2 text-xs font-semibold rounded-xl transition-all ${
              activeSubTab === 'statistiche'
                ? 'bg-emerald-500 text-zinc-950 shadow-sm'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            Statistiche
          </button>
        </div>

        {/* Single-line Time Bar + Collapsible Activity Filter Trigger */}
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0 flex-1">
            <FilterChipsBar
              ariaLabel="Filtra per intervallo temporale"
              mode="single"
              layout="scroll"
              items={TIME_OPTIONS.map(opt => ({
                id: opt.id,
                label: opt.label,
                title: opt.longLabel
              }))}
              value={timeFilter}
              onChange={setTimeFilter}
            />
          </div>

          <button
            type="button"
            aria-expanded={showFiltersPanel}
            onClick={() => setShowFiltersPanel(prev => !prev)}
            className={`min-h-[44px] h-11 px-3 rounded-xl text-xs font-medium flex items-center gap-1.5 border transition-colors shrink-0 ${
              showFiltersPanel || exerciseTypeFilter !== 'all'
                ? 'bg-zinc-800 border-zinc-700 text-white'
                : 'bg-transparent border-zinc-800/80 text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>{exerciseTypeFilter === 'all' ? 'Tipo' : activeTypeLabel}</span>
            {exerciseTypeFilter !== 'all' && (
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
            )}
          </button>
        </div>

        {/* Collapsible Activity Type Drawer */}
        {showFiltersPanel && (
          <div className="bg-zinc-900/80 border border-zinc-800/80 rounded-2xl p-3 space-y-2.5 animate-in fade-in duration-150">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-zinc-400">Filtra per categoria</span>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="min-h-[44px] px-2 -mr-2 text-xs text-emerald-400 hover:text-emerald-300 font-medium flex items-center gap-1"
                >
                  <RotateCcw className="w-3 h-3" />
                  Azzera
                </button>
              )}
            </div>
            <FilterChipsBar
              ariaLabel="Filtra per categoria di esercizio"
              mode="single"
              layout="wrap"
              items={TYPE_OPTIONS.map(opt => ({ id: opt.id, label: opt.label }))}
              value={exerciseTypeFilter}
              onChange={setExerciseTypeFilter}
            />
          </div>
        )}

        {/* Quiet Active Filter Indicator when panel is closed */}
        {hasActiveFilters && !showFiltersPanel && (
          <div className="flex items-center justify-between text-xs text-zinc-500 px-0.5">
            <span className="truncate">
              {activeTimeLabel}
              {exerciseTypeFilter !== 'all' ? ` · ${activeTypeLabel}` : ''}
            </span>
            <button
              type="button"
              onClick={resetFilters}
              className="min-h-[44px] px-2 -mr-2 text-zinc-400 hover:text-white font-medium shrink-0 ml-2"
            >
              Azzera
            </button>
          </div>
        )}
      </div>

      {/* ==================================================================== */}
      {/* VIEW 1: DIARIO SEDUTE                                                */}
      {/* ==================================================================== */}
      {activeSubTab === 'sedute' && (
        <div className="space-y-6 animate-in fade-in duration-200">
          {displayedSessions.length === 0 ? (
            <div className="bg-zinc-900/50 border border-zinc-800/70 rounded-2xl py-12 px-6 text-center">
              <Dumbbell className="w-8 h-8 text-zinc-700 mx-auto mb-3 stroke-[1.5]" />
              <h3 className="text-sm font-semibold text-zinc-200">Nessuna seduta trovata</h3>
              <p className="text-xs text-zinc-500 max-w-xs mx-auto mt-1 leading-relaxed">
                {hasActiveFilters
                  ? 'Nessun allenamento corrisponde ai filtri attivi.'
                  : 'Completa la tua prima seduta dalla schermata Allenati per visualizzarla qui.'}
              </p>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="mt-4 px-4 py-2 bg-zinc-800 hover:bg-zinc-700 text-xs font-medium text-white rounded-xl transition-colors"
                >
                  Mostra tutto lo storico
                </button>
              )}
            </div>
          ) : (
            groupedSessions.map(group => (
              <section key={group.key} className="space-y-2.5">
                {/* Subtle Month Section Header */}
                <div className="flex items-baseline justify-between px-1">
                  <h2 className="text-xs font-semibold text-zinc-400 capitalize tracking-wide">
                    {group.label}
                  </h2>
                  <span className="text-[11px] text-zinc-600 tabular-nums">
                    {group.sessions.length === 1 ? '1 seduta' : `${group.sessions.length} sedute`}
                  </span>
                </div>

                {/* Session Cards */}
                <div className="space-y-2.5">
                  {group.sessions.map(log => {
                    const isExpanded = expandedLogId === log.id;
                    const { summary: sessionVolSummary, byBlockIndex: sessionVolByBlockIndex } =
                      resolveSessionVolumeSummary(log);

                    const totalSetsCompleted = log.exerciseLogs.reduce(
                      (acc, ex) => acc + ex.sets.filter(s => s.completed).length,
                      0
                    );

                    const actualRestSec = log.totalActualRestSec || 0;
                    const avgRestSec =
                      log.averageRestSec ||
                      (log.restPeriods?.length ? Math.round(actualRestSec / log.restPeriods.length) : 0);

                    const hasExecutedCardio = isExecutedCardioLog(log.cardioLog);
                    const hasExecutedMetcon = isExecutedMetconLog(log.metconLog);
                    const metconPresentation =
                      hasExecutedMetcon && log.metconLog
                        ? buildMetconResultPresentation(log.metconLog, {
                            context: 'history'
                          })
                        : null;
                    const isPureCardio =
                      log.exerciseLogs.length === 0 && hasExecutedCardio && !hasExecutedMetcon;
                    const isPureMetcon =
                      log.exerciseLogs.length === 0 && hasExecutedMetcon && !hasExecutedCardio;

                    const realHrMetrics = getRealHeartRateSessionMetrics(log.heartRateData);
                    const displayedHrAvg = log.heartRateData?.isSimulated
                      ? log.heartRateData.avgBpm
                      : realHrMetrics?.avgBpm ?? 0;
                    const displayedHrMin = log.heartRateData?.isSimulated
                      ? log.heartRateData.minBpm
                      : realHrMetrics?.minBpm ?? 0;
                    const displayedHrMax = log.heartRateData?.isSimulated
                      ? log.heartRateData.maxBpm
                      : realHrMetrics?.maxBpm ?? 0;
                    const displayedHrSampleCount = log.heartRateData?.isSimulated
                      ? log.heartRateData.samples.length
                      : realHrMetrics?.sampleCount ?? 0;
                    const hrZones = log.heartRateData?.isSimulated
                      ? log.heartRateData.zones
                      : realHrMetrics?.zones;
                    const totalHrZoneSec = hrZones
                      ? hrZones.zone1RecoverySec +
                        hrZones.zone2AerobicSec +
                        hrZones.zone3TempoSec +
                        hrZones.zone4ThresholdSec +
                        hrZones.zone5AnaerobicSec
                      : 0;

                    const hasExpandableDetails =
                      log.exerciseLogs.length > 0 ||
                      hasExecutedMetcon ||
                      hasExecutedCardio ||
                      Boolean(log.generalNotes) ||
                      (Boolean(log.heartRateData) &&
                        (totalHrZoneSec > 0 || Boolean(log.heartRateData?.connectedDeviceName)));

                    const dateText = formatLocalSessionCardDate(getSessionTimestampMs(log));

                    const cardioEquipmentName =
                      hasExecutedCardio && log.cardioLog
                        ? CARDIO_EQUIPMENT_LABELS[log.cardioLog.equipment] || log.cardioLog.equipment
                        : '';
                    const sessionCaloriesKcal = resolveSessionCaloriesKcal(
                      log,
                      variants,
                      userProfile
                    );

                    return (
                      <article
                        key={log.id}
                        className="bg-zinc-900/90 border border-zinc-800/80 rounded-2xl overflow-hidden transition-colors"
                      >
                        {/* Top Row: Session Identity & Actions */}
                        <div className="flex items-center gap-3 px-4 py-3.5">
                          <button
                            type="button"
                            onClick={() =>
                              hasExpandableDetails &&
                              setExpandedLogId(isExpanded ? null : log.id)
                            }
                            className={`flex items-center gap-3 min-w-0 flex-1 text-left ${
                              hasExpandableDetails ? 'cursor-pointer' : 'cursor-default'
                            }`}
                          >
                            <div
                              className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                                isPureCardio
                                  ? 'bg-rose-500/10 text-rose-400'
                                  : isPureMetcon
                                  ? 'bg-amber-500/10 text-amber-400'
                                  : 'bg-emerald-500/10 text-emerald-400'
                              }`}
                            >
                              {isPureCardio ? (
                                <Activity className="w-4 h-4" />
                              ) : isPureMetcon ? (
                                <Flame className="w-4 h-4" />
                              ) : (
                                <Dumbbell className="w-4 h-4" />
                              )}
                            </div>

                            <div className="min-w-0 flex-1">
                              <h3 className="text-[15px] font-semibold text-white truncate leading-snug">
                                {log.routineTitle}
                              </h3>
                              <p className="text-xs text-zinc-400 mt-0.5 truncate tabular-nums">
                                <span className="capitalize">{dateText}</span>
                                <span className="text-zinc-600 mx-1.5">·</span>
                                <span className="text-zinc-300">
                                  {formatSecsToDuration(log.durationSec)}
                                </span>
                                {sessionCaloriesKcal > 0 && !isPureCardio && (
                                  <>
                                    <span className="text-zinc-600 mx-1.5">·</span>
                                    <span className="text-amber-400/95 font-medium">
                                      ~{sessionCaloriesKcal} kcal
                                    </span>
                                  </>
                                )}
                                {!isPureCardio && !isPureMetcon && log.exerciseLogs.length > 0 && (
                                  <>
                                    <span className="text-zinc-600 mx-1.5">·</span>
                                    <span>{log.exerciseLogs.length} esercizi</span>
                                  </>
                                )}
                                {isPureCardio && cardioEquipmentName && (
                                  <>
                                    <span className="text-zinc-600 mx-1.5">·</span>
                                    <span>{cardioEquipmentName}</span>
                                  </>
                                )}
                              </p>
                            </div>
                          </button>

                          <div className="flex items-center gap-0.5 shrink-0 -mr-2">
                            {hasExpandableDetails && (
                              <button
                                type="button"
                                onClick={() => setExpandedLogId(isExpanded ? null : log.id)}
                                className="min-w-[44px] min-h-[44px] w-11 h-11 rounded-xl flex items-center justify-center text-zinc-500 hover:text-zinc-200 hover:bg-zinc-800/70 transition-colors"
                                aria-label={isExpanded ? 'Chiudi dettagli' : 'Mostra dettagli'}
                              >
                                <ChevronDown
                                  className={`w-4 h-4 transition-transform duration-200 ${
                                    isExpanded ? 'rotate-180 text-zinc-200' : ''
                                  }`}
                                />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setSessionToDelete(log)}
                              className="min-w-[44px] min-h-[44px] w-11 h-11 rounded-xl flex items-center justify-center text-zinc-600 hover:text-red-400 hover:bg-red-500/10 transition-colors"
                              title="Elimina seduta"
                              aria-label="Elimina seduta"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>

                        {/* Hairline-Divided Key Metrics Row (Zero Nested Boxes) */}
                        <div className="border-t border-zinc-800/70 grid grid-cols-3 divide-x divide-zinc-800/70">
                          {isPureCardio && hasExecutedCardio && log.cardioLog ? (
                            <>
                              <div className="px-3 py-2.5 text-center">
                                <div className="text-[11px] text-zinc-500">Durata</div>
                                <div className="text-sm font-semibold text-white tabular-nums mt-0.5">
                                  {formatSecsToDuration(log.durationSec)}
                                </div>
                              </div>
                              <div className="px-3 py-2.5 text-center">
                                <div className="text-[11px] text-zinc-500">Calorie</div>
                                <div className="text-sm font-semibold text-white tabular-nums mt-0.5">
                                  {sessionCaloriesKcal > 0
                                    ? `${sessionCaloriesKcal} kcal`
                                    : '—'}
                                </div>
                              </div>
                              <div className="px-3 py-2.5 text-center">
                                <div className="text-[11px] text-zinc-500">Modalità</div>
                                <div className="text-sm font-semibold text-zinc-200 truncate mt-0.5">
                                  {log.cardioLog.mode === 'intervals' ? 'Intervalli' : 'A tempo'}
                                </div>
                                {log.cardioLog.totalIntervals ? (
                                  <div className="text-[10px] text-zinc-500 tabular-nums">
                                    {log.cardioLog.intervalsCompleted || log.cardioLog.totalIntervals}/
                                    {log.cardioLog.totalIntervals} giri
                                  </div>
                                ) : null}
                              </div>
                            </>
                          ) : isPureMetcon && hasExecutedMetcon && log.metconLog && metconPresentation ? (
                            <>
                              <div className="px-3 py-2.5 text-center">
                                <div className="text-[11px] text-zinc-500">
                                  {metconPresentation.formattedForTimeScore !== null
                                    ? 'Score'
                                    : 'Tempo Metcon'}
                                </div>
                                <div
                                  className={`text-sm font-semibold tabular-nums mt-0.5 ${
                                    metconPresentation.formattedForTimeScore !== null
                                      ? 'text-emerald-400'
                                      : metconPresentation.formattedElapsed !== null
                                      ? 'text-white'
                                      : 'text-zinc-500'
                                  }`}
                                >
                                  {metconPresentation.formattedForTimeScore ??
                                    metconPresentation.formattedElapsed ??
                                    '—'}
                                </div>
                              </div>
                              <div className="px-3 py-2.5 text-center">
                                <div className="text-[11px] text-zinc-500">
                                  {metconPresentation.roundsLabel}
                                </div>
                                <div className="text-sm font-semibold text-amber-400 tabular-nums mt-0.5">
                                  {metconPresentation.stationSummary ? (
                                    <>
                                      {metconPresentation.stationSummary.completed}/
                                      {metconPresentation.stationSummary.total}
                                      {metconPresentation.stationSummary.skipped > 0 ? (
                                        <span className="text-[10px] text-zinc-400 font-normal ml-1">
                                          ({metconPresentation.stationSummary.skipped} salt.)
                                        </span>
                                      ) : null}
                                    </>
                                  ) : (
                                    metconPresentation.roundsText ?? '—'
                                  )}
                                </div>
                              </div>
                              <div className="px-3 py-2.5 text-center">
                                <div className="text-[11px] text-zinc-500">Formato</div>
                                <div className="text-sm font-semibold text-zinc-200 truncate mt-0.5">
                                  {metconPresentation.protocolLabel}
                                </div>
                                {metconPresentation.statusLabel && (
                                  <div
                                    className={`text-[10px] truncate ${
                                      METCON_STATUS_TEXT_CLASSES[metconPresentation.statusTone]
                                    }`}
                                  >
                                    {metconPresentation.statusLabel}
                                  </div>
                                )}
                              </div>
                            </>
                          ) : (
                            <>
                              <div className="px-3 py-2.5 text-center">
                                <div className="text-[11px] text-zinc-500">Volume</div>
                                {(() => {
                                  const {
                                    verifiedVolumeKg,
                                    verifiedVolumeKgPerSide,
                                    unverifiedHistoricalVolumeUnknownUnit,
                                    s1PonderableCount,
                                    s1NonPonderableCount,
                                    s1UnresolvedCount,
                                    s2MissingCount,
                                    s3InvalidCount
                                  } = sessionVolSummary;
                                  const sessionBlockPresList = Array.from(
                                    sessionVolByBlockIndex.values()
                                  );
                                  const hasIncompletePonderableBlocks = sessionBlockPresList.some(
                                    p =>
                                      p.kind === 's1_ponderable' &&
                                      (p.statusLabel === 'Dati set incompleti' ||
                                        p.statusLabel ===
                                          'Volume parzialmente incompleto — dati set mancanti')
                                  );

                                  if (
                                    verifiedVolumeKg > 0 &&
                                    verifiedVolumeKgPerSide > 0
                                  ) {
                                    return (
                                      <>
                                        <div className="text-sm font-semibold text-emerald-400 tabular-nums mt-0.5">
                                          {verifiedVolumeKg.toLocaleString()} kg
                                        </div>
                                        <div className="text-[10px] text-emerald-400/85 tabular-nums">
                                          {verifiedVolumeKgPerSide.toLocaleString()} kg/lato
                                        </div>
                                        {unverifiedHistoricalVolumeUnknownUnit > 0 && (
                                          <div className="text-[10px] text-amber-400/90 tabular-nums">
                                            ~{unverifiedHistoricalVolumeUnknownUnit.toLocaleString()} non verif.
                                          </div>
                                        )}
                                        {hasIncompletePonderableBlocks && (
                                          <div className="text-[10px] text-amber-400/90">
                                            Dati set incompleti
                                          </div>
                                        )}
                                      </>
                                    );
                                  }

                                  if (verifiedVolumeKg > 0) {
                                    return (
                                      <>
                                        <div className="text-sm font-semibold text-emerald-400 tabular-nums mt-0.5">
                                          {verifiedVolumeKg.toLocaleString()} kg
                                        </div>
                                        {unverifiedHistoricalVolumeUnknownUnit > 0 && (
                                          <div className="text-[10px] text-amber-400/90 tabular-nums">
                                            ~{unverifiedHistoricalVolumeUnknownUnit.toLocaleString()} non verif.
                                          </div>
                                        )}
                                        {hasIncompletePonderableBlocks && (
                                          <div className="text-[10px] text-amber-400/90">
                                            Dati set incompleti
                                          </div>
                                        )}
                                      </>
                                    );
                                  }

                                  if (verifiedVolumeKgPerSide > 0) {
                                    return (
                                      <>
                                        <div className="text-sm font-semibold text-emerald-400 tabular-nums mt-0.5">
                                          {verifiedVolumeKgPerSide.toLocaleString()} kg/lato
                                        </div>
                                        {unverifiedHistoricalVolumeUnknownUnit > 0 && (
                                          <div className="text-[10px] text-amber-400/90 tabular-nums">
                                            ~{unverifiedHistoricalVolumeUnknownUnit.toLocaleString()} non verif.
                                          </div>
                                        )}
                                        {hasIncompletePonderableBlocks && (
                                          <div className="text-[10px] text-amber-400/90">
                                            Dati set incompleti
                                          </div>
                                        )}
                                      </>
                                    );
                                  }

                                  if (unverifiedHistoricalVolumeUnknownUnit > 0) {
                                    return (
                                      <>
                                        <div className="text-sm font-semibold text-amber-300 tabular-nums mt-0.5">
                                          ~{unverifiedHistoricalVolumeUnknownUnit.toLocaleString()}
                                        </div>
                                        <div className="text-[10px] text-amber-400/90">
                                          Unità sconosciuta
                                        </div>
                                      </>
                                    );
                                  }

                                  if (
                                    s1PonderableCount > 0 &&
                                    !hasIncompletePonderableBlocks &&
                                    s3InvalidCount === 0 &&
                                    s2MissingCount === 0 &&
                                    s1UnresolvedCount === 0
                                  ) {
                                    return (
                                      <div className="text-sm font-semibold text-emerald-400 tabular-nums mt-0.5">
                                        0 kg
                                      </div>
                                    );
                                  }

                                  const statusHint =
                                    s3InvalidCount > 0
                                      ? 'Snapshot non valido'
                                      : s1UnresolvedCount > 0
                                      ? 'Non risolto'
                                      : s2MissingCount > 0
                                      ? 'Non verificabile'
                                      : hasIncompletePonderableBlocks
                                      ? 'Dati set incompleti'
                                      : s1NonPonderableCount > 0
                                      ? 'Non ponderabile'
                                      : null;

                                  return (
                                    <>
                                      <div className="text-sm font-semibold text-zinc-400 tabular-nums mt-0.5">
                                        {totalSetsCompleted === 0 && !statusHint ? '0 kg' : '—'}
                                      </div>
                                      {statusHint && (
                                        <div
                                          className={`text-[10px] ${
                                            s3InvalidCount > 0 ||
                                            s1UnresolvedCount > 0 ||
                                            hasIncompletePonderableBlocks
                                              ? 'text-amber-400/90'
                                              : 'text-zinc-500'
                                          }`}
                                        >
                                          {statusHint}
                                        </div>
                                      )}
                                    </>
                                  );
                                })()}
                              </div>
                              <div className="px-3 py-2.5 text-center">
                                <div className="text-[11px] text-zinc-500">Serie</div>
                                <div className="text-sm font-semibold text-white tabular-nums mt-0.5">
                                  {totalSetsCompleted}
                                </div>
                              </div>
                              <div className="px-3 py-2.5 text-center">
                                <div className="text-[11px] text-zinc-500">Riposo</div>
                                <div className="text-sm font-semibold text-zinc-200 tabular-nums mt-0.5">
                                  {formatSecsToDuration(actualRestSec)}
                                </div>
                                {avgRestSec > 0 && (
                                  <div className="text-[10px] text-zinc-500 tabular-nums">
                                    Ø {avgRestSec}s
                                  </div>
                                )}
                              </div>
                            </>
                          )}
                        </div>

                        {/* Compact Inline Heart Rate Strip (Zero Overflow) */}
                        {log.heartRateData && (
                          <div className="border-t border-zinc-800/70 px-4 py-2.5 space-y-2">
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <div className="flex items-center gap-1.5 min-w-0 tabular-nums">
                                <Heart className="w-3.5 h-3.5 fill-current text-rose-400 shrink-0" />
                                <span className="font-semibold text-zinc-100 whitespace-nowrap">
                                  {displayedHrAvg || '—'} BPM
                                </span>
                                <span className="text-zinc-500 truncate">
                                  · Min {displayedHrMin || '—'} · Max{' '}
                                  {displayedHrMax || '—'}
                                </span>
                              </div>
                              {log.heartRateData.isSimulated && (
                                <span className="text-[10px] font-medium text-amber-400/90 shrink-0">
                                  Demo
                                </span>
                              )}
                            </div>

                            {hrZones && totalHrZoneSec > 0 && (
                              <div className="flex h-1.5 w-full rounded-full overflow-hidden bg-zinc-800/90 gap-px">
                                {HEART_RATE_ZONES.map(z => {
                                  const sec = hrZones[z.breakdownKey];
                                  if (sec <= 0) return null;
                                  return (
                                    <div
                                      key={z.zone}
                                      className={`${z.dotClass} h-full`}
                                      style={{
                                        width: `${(sec / totalHrZoneSec) * 100}%`
                                      }}
                                    />
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        )}

                        {/* Expanded Details Drawer */}
                        {isExpanded && hasExpandableDetails && (
                          <div className="border-t border-zinc-800/80 bg-zinc-950/50 divide-y divide-zinc-800/60 animate-in fade-in duration-150">
                            {/* Exercise Sets Breakdown */}
                            {log.exerciseLogs.length > 0 && (
                              <div className="px-4 py-3 space-y-3">
                                <div className="text-[11px] font-medium text-zinc-500">
                                  Esercizi e carichi
                                </div>
                                <div className="divide-y divide-zinc-800/50">
                                  {log.exerciseLogs.map((ex, i) => {
                                    const blockState = classifyExerciseBlockSemantics(ex);
                                    const variantPres = sessionVolByBlockIndex.get(i);

                                    let rightBadge = 'Semantica non verificabile';
                                    let badgeTone: 'neutral' | 'caution' = 'neutral';
                                    let sublineNote: string | null = null;

                                    if (blockState.status === 's1_resolved') {
                                      const snap = blockState.snapshot;
                                      rightBadge = snap.isDynamicBodyweightStrength
                                        ? 'Corpo libero'
                                        : snap.metricKind === 'isometric'
                                        ? 'Isometria'
                                        : snap.metricKind === 'carry'
                                        ? 'Carry'
                                        : snap.category === 'cardio' ||
                                          (snap.metricKind === 'cardio' && !snap.category)
                                        ? 'Cardio'
                                        : ex.isStandalone
                                        ? 'Extra singolo'
                                        : snap.category
                                        ? CATEGORY_LABELS[snap.category]
                                        : ex.isFondamentale
                                        ? 'Fondamentale'
                                        : 'Complementare';

                                      if (snap.isDynamicBodyweightStrength) {
                                        const bwPart =
                                          typeof snap.bodyweightKgUsed === 'number' &&
                                          Number.isFinite(snap.bodyweightKgUsed)
                                            ? ` · Storico su profilo ${snap.bodyweightKgUsed} kg${
                                                typeof snap.heightCmUsed === 'number' &&
                                                Number.isFinite(snap.heightCmUsed)
                                                  ? ` · ${snap.heightCmUsed} cm`
                                                  : ''
                                              }`
                                            : '';
                                        const recordedVol =
                                          snap.hasIncompleteVolumeData === true
                                            ? null
                                            : toFiniteNumber(snap.recordedVolumeKg);
                                        sublineNote =
                                          recordedVol !== null
                                            ? `Volume storico: ${recordedVol.toLocaleString()} kg${bwPart}`
                                            : `Volume storico: — (dati set incompleti)${bwPart}`;
                                      }
                                    } else if (blockState.status === 's1_unresolved') {
                                      rightBadge = 'Variante non risolta';
                                      badgeTone = 'caution';
                                      sublineNote = 'Variante non risolta · nessuna unità dedotta';
                                    } else if (blockState.status === 's3') {
                                      rightBadge = 'Snapshot non valido';
                                      badgeTone = 'caution';
                                      sublineNote = 'Snapshot non valido · valori grezzi senza unità';
                                    } else {
                                      rightBadge = 'Semantica non verificabile';
                                      badgeTone =
                                        variantPres?.kind === 's2_unverified_volume'
                                          ? 'caution'
                                          : 'neutral';
                                      if (
                                        variantPres?.kind === 's2_unverified_volume' &&
                                        variantPres.unverifiedHistoricalVolumeUnknownUnit !== null
                                      ) {
                                        sublineNote = `Volume storico non verificato — unità sconosciuta: ~${variantPres.unverifiedHistoricalVolumeUnknownUnit.toLocaleString()}`;
                                      } else {
                                        sublineNote = 'Valori grezzi storici senza unità verificabile';
                                      }
                                    }

                                    return (
                                      <div key={i} className="py-2.5 first:pt-0 last:pb-0 space-y-1.5">
                                        <div className="flex items-baseline justify-between gap-2">
                                          <span className="text-xs font-semibold text-zinc-100 truncate">
                                            {ex.variantName}
                                          </span>
                                          <span
                                            className={`text-[11px] shrink-0 ${
                                              badgeTone === 'caution'
                                                ? 'text-amber-400/90'
                                                : 'text-zinc-500'
                                            }`}
                                          >
                                            {rightBadge}
                                          </span>
                                        </div>

                                        <div className="flex flex-wrap gap-x-2 gap-y-1 text-xs font-mono tabular-nums">
                                          {ex.sets.map((s, si) => {
                                            const wVal = toFiniteNumber(s.actualWeight);
                                            const rVal = toFiniteNumber(s.actualReps);
                                            let setDisplay: string;
                                            if (blockState.status === 's1_resolved') {
                                              const snap = blockState.snapshot;
                                              const unitLbl = getSemanticUnitLabel(snap.defaultUnit);
                                              if (snap.isDynamicBodyweightStrength) {
                                                const ext =
                                                  wVal === null
                                                    ? '—'
                                                    : wVal > 0
                                                    ? `+${wVal} kg zavorra`
                                                    : '0 kg zavorra';
                                                const repsTxt =
                                                  rVal === null ? '—' : `${rVal} rip`;
                                                setDisplay = `${ext} × ${repsTxt}`;
                                              } else if (
                                                snap.metricKind === 'cardio' ||
                                                snap.defaultUnit === 'metri' ||
                                                snap.defaultUnit === 'calorie' ||
                                                snap.metricKind === 'carry'
                                              ) {
                                                if (wVal === null && rVal === null) {
                                                  setDisplay = '—';
                                                } else if (wVal === null) {
                                                  setDisplay = `— ${unitLbl} ×${rVal}`;
                                                } else if (rVal === null) {
                                                  setDisplay = `${wVal} ${unitLbl} ×—`;
                                                } else if (rVal === 1) {
                                                  setDisplay = `${wVal} ${unitLbl}`;
                                                } else {
                                                  setDisplay = `${wVal} ${unitLbl} ×${rVal}`;
                                                }
                                              } else if (
                                                snap.metricKind === 'weighted_per_side' ||
                                                snap.defaultUnit === 'kg_lato'
                                              ) {
                                                setDisplay = `${
                                                  wVal === null ? '—' : wVal
                                                } kg/lato×${rVal === null ? '—' : rVal}`;
                                              } else if (snap.metricKind === 'isometric') {
                                                const wPart =
                                                  wVal !== null && wVal > 0 ? `+${wVal}kg×` : '';
                                                const rPart = rVal === null ? '—' : `${rVal}s`;
                                                setDisplay = `${wPart}${rPart}`;
                                              } else if (snap.defaultUnit === 'ripetizioni') {
                                                const wPart =
                                                  wVal !== null && wVal > 0 ? `${wVal} · ` : '';
                                                const rPart = rVal === null ? '—' : `${rVal} rip`;
                                                setDisplay = `${wPart}${rPart}`;
                                              } else {
                                                setDisplay = `${
                                                  wVal === null ? '—' : `${wVal}kg`
                                                }×${rVal === null ? '—' : rVal}`;
                                              }
                                            } else {
                                              if (wVal === null && rVal === null) {
                                                setDisplay = '—';
                                              } else if (wVal === null) {
                                                setDisplay = `— × ${rVal}`;
                                              } else if (rVal === null) {
                                                setDisplay = `${wVal}`;
                                              } else {
                                                setDisplay =
                                                  rVal > 0 || rVal === 0
                                                    ? rVal === 0
                                                      ? `${wVal} × 0`
                                                      : `${wVal} × ${rVal}`
                                                    : `${wVal}`;
                                              }
                                            }

                                            return (
                                              <span
                                                key={si}
                                                className={
                                                  s.completed
                                                    ? blockState.status === 's1_resolved'
                                                      ? 'text-emerald-400/95'
                                                      : badgeTone === 'caution'
                                                      ? 'text-amber-300/95'
                                                      : 'text-zinc-300'
                                                    : 'text-zinc-600 line-through'
                                                }
                                              >
                                                {setDisplay}
                                                {si < ex.sets.length - 1 && (
                                                  <span className="text-zinc-700 ml-2">·</span>
                                                )}
                                              </span>
                                            );
                                          })}
                                        </div>

                                        {sublineNote && (
                                          <div
                                            className={`text-[10px] tabular-nums ${
                                              badgeTone === 'caution'
                                                ? 'text-amber-400/90'
                                                : 'text-zinc-500'
                                            }`}
                                          >
                                            {sublineNote}
                                          </div>
                                        )}
                                      </div>
                                    );
                                  })}
                                </div>
                              </div>
                            )}

                            {/* Metcon Details */}
                            {hasExecutedMetcon && log.metconLog && metconPresentation && (
                              <div className="px-4 py-3 space-y-2.5">
                                <div className="flex items-baseline justify-between gap-2">
                                  <span className="text-xs font-semibold text-amber-400 truncate">
                                    Metcon · {log.metconLog.title}
                                  </span>
                                  {metconPresentation.statusLabel && (
                                    <span
                                      className={`text-[11px] font-medium shrink-0 ${
                                        METCON_STATUS_TEXT_CLASSES[metconPresentation.statusTone]
                                      }`}
                                    >
                                      {metconPresentation.statusLabel}
                                    </span>
                                  )}
                                </div>

                                <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-zinc-400 tabular-nums">
                                  <span>
                                    Formato:{' '}
                                    <strong className="text-zinc-200 font-medium">
                                      {metconPresentation.protocolLabel}
                                    </strong>
                                  </span>
                                  {metconPresentation.formattedForTimeScore !== null && (
                                    <span>
                                      Score For Time:{' '}
                                      <strong className="text-emerald-400 font-mono font-semibold">
                                        {metconPresentation.formattedForTimeScore}
                                      </strong>
                                    </span>
                                  )}
                                  {metconPresentation.formattedElapsed !== null && (
                                    <span>
                                      Tempo effettivo:{' '}
                                      <strong className="text-zinc-200 font-mono font-medium">
                                        {metconPresentation.formattedElapsed}
                                      </strong>
                                    </span>
                                  )}
                                  {metconPresentation.formattedTimeCap !== null && (
                                    <span>
                                      Time Cap:{' '}
                                      <strong className="text-zinc-200 font-mono font-medium">
                                        {metconPresentation.formattedTimeCap}
                                      </strong>
                                    </span>
                                  )}
                                  {metconPresentation.formattedTimeCap === null &&
                                    metconPresentation.formattedPrescribedDuration !== null && (
                                      <span>
                                        Durata prescritta:{' '}
                                        <strong className="text-zinc-200 font-mono font-medium">
                                          {metconPresentation.formattedPrescribedDuration}
                                        </strong>
                                      </span>
                                    )}
                                  {metconPresentation.roundsText !== null && (
                                    <span>
                                      {metconPresentation.roundsLabel}:{' '}
                                      <strong className="text-zinc-200 font-mono font-medium">
                                        {metconPresentation.roundsText}
                                      </strong>
                                    </span>
                                  )}
                                  <span>
                                    Durata seduta:{' '}
                                    <strong className="text-zinc-300 font-medium">
                                      {formatSecsToDuration(log.durationSec)}
                                    </strong>
                                  </span>
                                </div>

                                {metconPresentation.instructionsText && (
                                  <div className="text-xs text-zinc-400 leading-snug pt-0.5">
                                    <span className="text-zinc-500 font-medium">
                                      Istruzioni circuito:{' '}
                                    </span>
                                    <span className="text-zinc-300">
                                      {metconPresentation.instructionsText}
                                    </span>
                                  </div>
                                )}

                                {log.metconLog.movements && log.metconLog.movements.length > 0 && (
                                  <div className="space-y-1.5">
                                    {log.metconLog.movements.map((m, mi) => {
                                      const movementNote =
                                        typeof m.note === 'string' && m.note.trim().length > 0
                                          ? m.note.trim()
                                          : null;
                                      return (
                                        <div key={mi} className="space-y-0.5">
                                          <div className="flex items-baseline justify-between gap-2 text-xs">
                                            <span className="text-zinc-300 truncate">{m.name}</span>
                                            <span className="font-mono text-zinc-400 shrink-0 tabular-nums">
                                              {formatMetconMovementMeta(m, { calorieUnit: 'kcal' })}
                                            </span>
                                          </div>
                                          {movementNote && (
                                            <p className="text-[11px] text-zinc-500 leading-snug">
                                              {movementNote}
                                            </p>
                                          )}
                                        </div>
                                      );
                                    })}
                                  </div>
                                )}

                                {metconPresentation.sensationsText && (
                                  <p className="text-xs text-zinc-400 leading-snug pt-0.5">
                                    <span className="text-zinc-500 font-medium">Sensazioni: </span>
                                    <span className="italic">
                                      "{metconPresentation.sensationsText}"
                                    </span>
                                  </p>
                                )}
                              </div>
                            )}

                            {/* Cardio Details */}
                            {hasExecutedCardio && log.cardioLog && (
                              <div className="px-4 py-3 space-y-1.5">
                                <div className="flex items-baseline justify-between gap-2 text-xs">
                                  <span className="font-semibold text-zinc-200 truncate">
                                    {cardioEquipmentName}
                                  </span>
                                  <span className="text-zinc-400 tabular-nums shrink-0">
                                    {log.cardioLog.durationMin} min
                                    {log.cardioLog.distanceMeters && log.cardioLog.distanceMeters > 0
                                      ? ` · ${log.cardioLog.distanceMeters} m`
                                      : ''}
                                    {!isPureCardio &&
                                    log.cardioLog.caloriesKcal &&
                                    log.cardioLog.caloriesKcal > 0
                                      ? ` · ${log.cardioLog.caloriesKcal} kcal`
                                      : ''}
                                  </span>
                                </div>
                                {log.cardioLog.sensations && (
                                  <p className="text-xs text-zinc-400 italic">
                                    "{log.cardioLog.sensations}"
                                  </p>
                                )}
                              </div>
                            )}

                            {/* Detailed HR Zones & Sensor Info */}
                            {log.heartRateData &&
                              (totalHrZoneSec > 0 || log.heartRateData.connectedDeviceName) && (
                                <div className="px-4 py-3 space-y-2.5">
                                  <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-500">
                                    <span className="truncate">
                                      {log.heartRateData.connectedDeviceName || 'Fascia Cardio'}
                                      {log.heartRateData.isSimulated ? ' · Demo' : ''}
                                    </span>
                                    <span className="tabular-nums shrink-0">
                                      {displayedHrSampleCount} campioni
                                    </span>
                                  </div>

                                  {hrZones && totalHrZoneSec > 0 && (
                                    <div className="grid grid-cols-5 gap-1 text-center tabular-nums">
                                      {HEART_RATE_ZONES.map(z => (
                                        <div key={z.zone} className="space-y-0.5">
                                          <div className="flex items-center justify-center gap-1 text-[10px] text-zinc-400">
                                            <span className={`w-1.5 h-1.5 rounded-full ${z.dotClass}`} />
                                            <span>{z.zone}</span>
                                          </div>
                                          <div className="text-[11px] font-mono text-zinc-300">
                                            {formatCompactZoneTime(hrZones[z.breakdownKey])}
                                          </div>
                                        </div>
                                      ))}
                                    </div>
                                  )}
                                </div>
                              )}

                            {/* General Session Notes */}
                            {log.generalNotes && (
                              <div className="px-4 py-3 text-xs text-zinc-400">
                                <span className="text-zinc-500">Note · </span>
                                {log.generalNotes}
                              </div>
                            )}
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              </section>
            ))
          )}
        </div>
      )}

      {/* ==================================================================== */}
      {/* VIEW 2: STATISTICHE & ANALISI                                        */}
      {/* ==================================================================== */}
      {activeSubTab === 'statistiche' && (
        <div className="space-y-5 animate-in fade-in duration-200">
          {/* Primary KPI Matrix (Single Surface, Clean 2x2 Hairlines) */}
          <section className="bg-zinc-900/90 border border-zinc-800/80 rounded-2xl overflow-hidden">
            <div className="grid grid-cols-2 divide-x divide-zinc-800/70 border-b border-zinc-800/70">
              <div className="p-4">
                <div className="text-xs text-zinc-500">Volume sollevato</div>
                {filteredStats.hasIncompletePonderableData &&
                !filteredStats.hasCompletePonderableBlock ? (
                  <>
                    <div className="text-2xl font-semibold text-amber-300 tabular-nums tracking-tight mt-1">
                      —
                    </div>
                    <div className="text-[11px] text-amber-400/90 tabular-nums mt-0.5">
                      Dati set incompleti · {filteredStats.totalSetsCompleted} serie
                    </div>
                  </>
                ) : (
                  <>
                    <div className="text-2xl font-semibold text-emerald-400 tabular-nums tracking-tight mt-1">
                      {filteredStats.volumeSummary.verifiedVolumeKg === 0 &&
                      filteredStats.volumeSummary.verifiedVolumeKgPerSide > 0
                        ? `${filteredStats.volumeSummary.verifiedVolumeKgPerSide.toLocaleString()} kg/lato`
                        : filteredStats.volumeSummary.verifiedVolumeKg >= 1000
                        ? `${(filteredStats.volumeSummary.verifiedVolumeKg / 1000).toFixed(1)} t`
                        : `${filteredStats.volumeSummary.verifiedVolumeKg.toLocaleString()} kg`}
                    </div>
                    <div className="text-[11px] text-zinc-500 tabular-nums mt-0.5">
                      {filteredStats.volumeSummary.verifiedVolumeKg.toLocaleString()} kg · {filteredStats.totalSetsCompleted} serie
                    </div>
                  </>
                )}
                {filteredStats.volumeSummary.verifiedVolumeKgPerSide > 0 && (
                  <div className="text-[11px] text-emerald-400/85 tabular-nums mt-0.5">
                    {filteredStats.volumeSummary.verifiedVolumeKgPerSide.toLocaleString()} kg/lato (separato)
                  </div>
                )}
                {filteredStats.hasIncompletePonderableData &&
                  filteredStats.hasCompletePonderableBlock && (
                    <div className="text-[11px] text-amber-400/90 tabular-nums mt-0.5">
                      Alcuni set hanno dati incompleti (esclusi)
                    </div>
                  )}
                {filteredStats.volumeSummary.unverifiedHistoricalVolumeUnknownUnit > 0 && (
                  <div className="text-[11px] text-amber-400/90 tabular-nums mt-0.5">
                    Storico non verificato (unità sconosciuta): ~
                    {filteredStats.volumeSummary.unverifiedHistoricalVolumeUnknownUnit.toLocaleString()}
                  </div>
                )}
              </div>

              <div className="p-4">
                <div className="text-xs text-zinc-500">Tempo totale</div>
                <div className="text-2xl font-semibold text-white tabular-nums tracking-tight mt-1">
                  {formatSecsToDuration(filteredStats.totalDurationSec)}
                </div>
                <div className="text-[11px] text-zinc-500 tabular-nums mt-0.5">
                  Ø {filteredStats.avgDurationMin} min / seduta
                  {exerciseTypeFilter !== 'all' && filteredStats.sessionsCount > 0
                    ? ' (intere sedute)'
                    : ''}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 divide-x divide-zinc-800/70">
              <div className="p-4">
                <div className="text-xs text-zinc-500">Riposo medio</div>
                <div className="text-xl font-semibold text-zinc-100 tabular-nums mt-1">
                  {filteredStats.avgRestSec > 0 ? `${filteredStats.avgRestSec}s` : '—'}
                </div>
                <div className="text-[11px] text-zinc-500 tabular-nums mt-0.5">
                  {formatSecsToDuration(filteredStats.totalActualRestSec)} ·{' '}
                  {filteredStats.totalRestPeriodsCount} pause
                </div>
              </div>

              <div className="p-4">
                <div className="text-xs text-zinc-500">Sedute analizzate</div>
                <div className="text-xl font-semibold text-zinc-100 tabular-nums mt-1">
                  {filteredStats.sessionsCount}
                </div>
                <div className="text-[11px] text-zinc-500 truncate mt-0.5">
                  {activeTimeLabel}
                  {exerciseTypeFilter !== 'all' ? ` · ${activeTypeLabel}` : ''}
                </div>
              </div>
            </div>
          </section>

          {/* Unified Conditioning & Telemetry Section */}
          {(filteredStats.totalEstimatedKcal > 0 ||
            filteredStats.cardioSessionsCount > 0 ||
            filteredStats.metconSessionsCount > 0 ||
            filteredStats.hrSessionsCount > 0) && (
            <section className="space-y-2">
              <h2 className="text-xs font-semibold text-zinc-400 px-1">
                Conditioning & Telemetria
              </h2>
              <div className="bg-zinc-900/90 border border-zinc-800/80 rounded-2xl divide-y divide-zinc-800/70">
                {filteredStats.totalEstimatedKcal > 0 && (
                  <div className="px-4 py-3.5 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-8 h-8 rounded-xl bg-amber-500/10 text-amber-400 flex items-center justify-center shrink-0">
                        <Flame className="w-4 h-4 fill-current" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-white">Consumo Calorico Stimato</div>
                        <div className="text-xs text-zinc-500 tabular-nums">
                          {exerciseTypeFilter !== 'all'
                            ? `Totale sedute filtrate · profilo ${userProfile.weightKg}kg`
                            : `Profilo ${userProfile.weightKg}kg · esercizi & FC`}
                        </div>
                      </div>
                    </div>
                    <div className="text-right tabular-nums shrink-0">
                      <div className="text-sm font-semibold text-amber-400">
                        {filteredStats.totalEstimatedKcal.toLocaleString()} kcal
                      </div>
                      <div className="text-[11px] text-zinc-500">
                        {filteredStats.sessionsCount > 0
                          ? `Ø ${Math.round(filteredStats.totalEstimatedKcal / filteredStats.sessionsCount)} / seduta`
                          : ''}
                      </div>
                    </div>
                  </div>
                )}
                {filteredStats.cardioSessionsCount > 0 && (
                  <div className="px-4 py-3.5 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-8 h-8 rounded-xl bg-cyan-500/10 text-cyan-400 flex items-center justify-center shrink-0">
                        <Activity className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-white">Cardio</div>
                        <div className="text-xs text-zinc-500 tabular-nums">
                          {filteredStats.cardioSessionsCount}{' '}
                          {filteredStats.cardioSessionsCount === 1 ? 'seduta' : 'sedute'}
                        </div>
                      </div>
                    </div>
                    <div className="text-right tabular-nums shrink-0">
                      <div className="text-sm font-semibold text-zinc-100">
                        {filteredStats.totalCardioMin} min
                      </div>
                      <div className="text-[11px] text-zinc-500">
                        {filteredStats.totalCardioKcal.toLocaleString()} kcal
                        {filteredStats.totalCardioMeters > 0
                          ? ` · ${(filteredStats.totalCardioMeters / 1000).toFixed(1)} km`
                          : ''}
                      </div>
                    </div>
                  </div>
                )}

                {filteredStats.metconSessionsCount > 0 && (
                  <div className="px-4 py-3.5 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-8 h-8 rounded-xl bg-amber-500/10 text-amber-400 flex items-center justify-center shrink-0">
                        <Flame className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-white">Metcon & Circuiti</div>
                        <div className="text-xs text-zinc-500 tabular-nums">
                          {filteredStats.metconSessionsCount}{' '}
                          {filteredStats.metconSessionsCount === 1 ? 'sessione' : 'sessioni'}
                        </div>
                      </div>
                    </div>
                    <div className="text-right tabular-nums shrink-0">
                      <div className="text-sm font-semibold text-zinc-100">
                        {filteredStats.intervalMetconSessionsCount === 0
                          ? `${filteredStats.totalMetconRounds} round`
                          : filteredStats.intervalMetconSessionsCount ===
                              filteredStats.metconSessionsCount
                            ? filteredStats.intervalStationsTotal > 0
                              ? `${filteredStats.intervalStationsCompleted}/${filteredStats.intervalStationsTotal} stazioni`
                              : `${filteredStats.intervalMetconSessionsCount} sessioni`
                            : `${filteredStats.totalMetconRounds} round · ${filteredStats.intervalStationsCompleted}/${filteredStats.intervalStationsTotal} staz.`}
                      </div>
                      <div className="text-[11px] text-zinc-500">
                        {filteredStats.intervalMetconSessionsCount === 0
                          ? 'Giri completati'
                          : filteredStats.intervalMetconSessionsCount ===
                              filteredStats.metconSessionsCount
                            ? 'Stazioni INTERVAL completate'
                            : 'Giri e stazioni completati'}
                      </div>
                    </div>
                  </div>
                )}

                {filteredStats.hrSessionsCount > 0 && (
                  <div className="px-4 py-3.5 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-8 h-8 rounded-xl bg-rose-500/10 text-rose-400 flex items-center justify-center shrink-0">
                        <Heart className="w-4 h-4 fill-current" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-white">Frequenza Cardiaca</div>
                        <div className="text-xs text-zinc-500 tabular-nums">
                          {filteredStats.hrSessionsCount}{' '}
                          {filteredStats.hrSessionsCount === 1 ? 'seduta' : 'sedute'} monitorate
                        </div>
                      </div>
                    </div>
                    <div className="text-right tabular-nums shrink-0">
                      <div className="text-sm font-semibold text-zinc-100">
                        Ø {filteredStats.avgHrOverall} BPM
                      </div>
                      <div className="text-[11px] text-zinc-500">
                        Picco {filteredStats.overallMaxBpm} BPM
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </section>
          )}

          {/* Exercise Leaderboard (Homogeneous Units Strictly Separated) */}
          <section className="space-y-2">
            <div className="flex items-baseline justify-between px-1">
              <h2 className="text-xs font-semibold text-zinc-400">
                Carichi & Volume per Esercizio
              </h2>
              <span className="text-[11px] text-zinc-600 tabular-nums">
                {filteredStats.totalExerciseBucketsCount} esercizi
              </span>
            </div>

            {filteredStats.totalExerciseBucketsCount === 0 ? (
              <div className="bg-zinc-900/90 border border-zinc-800/80 rounded-2xl overflow-hidden">
                <div className="py-8 px-4 text-center space-y-3">
                  <p className="text-xs text-zinc-500">
                    {filteredStats.sessionsCount === 0
                      ? 'Nessuna seduta corrisponde ai filtri selezionati.'
                      : 'Nessun esercizio registrato con i filtri selezionati.'}
                  </p>
                  {filteredStats.sessionsCount === 0 && hasActiveFilters && (
                    <button
                      type="button"
                      onClick={resetFilters}
                      className="px-3.5 py-1.5 bg-zinc-800 hover:bg-zinc-700 text-xs font-medium text-white rounded-xl transition-colors"
                    >
                      Mostra tutto lo storico
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                {exerciseSections.map(section => (
                  <div
                    key={section.id}
                    className="bg-zinc-900/90 border border-zinc-800/80 rounded-2xl overflow-hidden"
                  >
                    <div className="px-4 py-2 border-b border-zinc-800/70 bg-zinc-950/40 flex items-center justify-between">
                      <span className="text-[11px] font-medium text-zinc-400">
                        {section.title}
                      </span>
                      <span className="text-[10px] text-zinc-600 tabular-nums">
                        {section.items.length}
                      </span>
                    </div>
                    <div className="divide-y divide-zinc-800/60">
                      {section.items.map((ex, idx) => {
                        const isWeightedKg = ex.group === 'weighted_kg';
                        const isWeightedPerSide = ex.group === 'weighted_kg_lato';
                        const isNonPonderable = ex.group === 'non_ponderable';
                        const isUnverified = ex.group === 'unverified';
                        const isIso = ex.metricKind === 'isometric';
                        const isCarry = ex.metricKind === 'carry';
                        const isCardio = ex.metricKind === 'cardio';
                        const unitLbl = ex.unitLabel || 'kg';

                        let primaryRightText: string;
                        let secondaryRightText: string;
                        let leftSublineText: string;
                        const maxExt = ex.maxExternalWeight;
                        const maxDurOrReps = ex.maxDurationOrReps;
                        const totalRepsText =
                          ex.totalReps !== null ? ex.totalReps.toLocaleString() : '—';

                        if (isWeightedKg) {
                          if (ex.isDynamicBodyweightStrength) {
                            primaryRightText =
                              maxExt === null
                                ? '—'
                                : maxExt > 0
                                ? `+${maxExt} kg zavorra`
                                : '0 kg zavorra';
                            secondaryRightText =
                              ex.verifiedVolumeKg !== null
                                ? `${ex.verifiedVolumeKg.toLocaleString()} kg vol`
                                : '—';
                            leftSublineText = `${ex.completedSets} serie · ${totalRepsText} rip · Corpo libero${
                              ex.snapshotBiometricsNote ? ` · ${ex.snapshotBiometricsNote}` : ''
                            }`;
                          } else {
                            primaryRightText = maxExt !== null ? `${maxExt} kg` : '—';
                            secondaryRightText =
                              ex.verifiedVolumeKg !== null
                                ? `${ex.verifiedVolumeKg.toLocaleString()} kg vol`
                                : '—';
                            leftSublineText = `${ex.completedSets} serie · ${totalRepsText} rip · ${
                              ex.category ? CATEGORY_LABELS[ex.category] : 'Verificato'
                            }`;
                          }
                        } else if (isWeightedPerSide) {
                          primaryRightText = maxExt !== null ? `${maxExt} kg/lato` : '—';
                          secondaryRightText =
                            ex.verifiedVolumeKgPerSide !== null
                              ? `${ex.verifiedVolumeKgPerSide.toLocaleString()} kg/lato vol`
                              : '—';
                          leftSublineText = `${ex.completedSets} serie · ${totalRepsText} rip · ${
                            ex.category ? CATEGORY_LABELS[ex.category] : 'Verificato'
                          }`;
                        } else if (isNonPonderable) {
                          const usesIntervalLabel =
                            isCardio ||
                            ex.defaultUnit === 'metri' ||
                            ex.defaultUnit === 'calorie';
                          if (usesIntervalLabel) {
                            primaryRightText =
                              maxExt !== null ? `${maxExt} ${unitLbl}` : '—';
                            secondaryRightText =
                              ex.defaultUnit === 'calorie'
                                ? ex.totalMetricAmount !== null
                                  ? `${ex.totalMetricAmount.toLocaleString()} cal tot`
                                  : '—'
                                : ex.defaultUnit === 'metri'
                                ? ex.totalMetricAmount !== null
                                  ? `${ex.totalMetricAmount.toLocaleString()} m tot`
                                  : '—'
                                : `${ex.completedSets} serie`;
                          } else if (isIso) {
                            primaryRightText =
                              maxDurOrReps === null
                                ? maxExt !== null && maxExt > 0
                                  ? `+${maxExt} kg · —`
                                  : '—'
                                : maxExt !== null && maxExt > 0
                                ? `+${maxExt} kg · ${maxDurOrReps} s`
                                : `${maxDurOrReps} s`;
                            secondaryRightText =
                              ex.totalReps !== null
                                ? `${ex.totalReps.toLocaleString()} s tot`
                                : '—';
                          } else if (isCarry) {
                            primaryRightText =
                              maxExt !== null ? `${maxExt} ${unitLbl}` : '—';
                            secondaryRightText = `${ex.completedSets} serie`;
                          } else {
                            primaryRightText =
                              maxDurOrReps === null
                                ? maxExt !== null && maxExt > 0
                                  ? `${maxExt} · —`
                                  : '—'
                                : maxExt !== null && maxExt > 0
                                ? `${maxExt} · ${maxDurOrReps} rip`
                                : `${maxDurOrReps} rip`;
                            secondaryRightText =
                              ex.totalReps !== null
                                ? `${ex.totalReps.toLocaleString()} rip tot`
                                : '—';
                          }
                          const countUnit = isIso
                            ? 's'
                            : usesIntervalLabel
                            ? 'serie/intervalli'
                            : 'rip';
                          leftSublineText = `${ex.completedSets} serie · ${
                            ex.totalReps !== null ? ex.totalReps : '—'
                          } ${countUnit} · ${
                            ex.category ? CATEGORY_LABELS[ex.category] : 'Non ponderabile'
                          }`;
                        } else {
                          primaryRightText =
                            maxExt === null && maxDurOrReps === null
                              ? '—'
                              : maxExt === null
                              ? `— × ${maxDurOrReps}`
                              : maxDurOrReps === null
                              ? `${maxExt}`
                              : `${maxExt} × ${maxDurOrReps}`;
                          secondaryRightText =
                            ex.semanticStatus === 's2' &&
                            ex.unverifiedHistoricalVolumeUnknownUnit > 0
                              ? `~${ex.unverifiedHistoricalVolumeUnknownUnit.toLocaleString()} non verif.`
                              : `${ex.completedSets} serie · unità n/d`;
                          const statusTxt =
                            ex.semanticStatus === 's3'
                              ? 'Snapshot non valido'
                              : ex.semanticStatus === 's1_unresolved'
                              ? 'Variante non risolta'
                              : 'Semantica non verificabile';
                          leftSublineText = `${ex.completedSets} serie · ${statusTxt}`;
                        }

                        return (
                          <div
                            key={ex.aggregateKey}
                            className="px-4 py-3 flex items-center justify-between gap-3"
                          >
                            <div className="flex items-baseline gap-2.5 min-w-0">
                              <span className="text-[11px] font-mono text-zinc-600 w-5 shrink-0 tabular-nums">
                                {String(idx + 1).padStart(2, '0')}
                              </span>
                              <div className="min-w-0">
                                <div className="text-sm font-medium text-zinc-100 truncate">
                                  {ex.variantName}
                                </div>
                                <div
                                  className={`text-[11px] truncate mt-0.5 tabular-nums ${
                                    isUnverified ? 'text-amber-400/85' : 'text-zinc-500'
                                  }`}
                                >
                                  {leftSublineText}
                                </div>
                              </div>
                            </div>

                            <div className="text-right shrink-0 tabular-nums">
                              <div
                                className={`text-sm font-semibold ${
                                  isUnverified ? 'text-amber-300' : 'text-emerald-400'
                                }`}
                              >
                                {primaryRightText}
                              </div>
                              <div className="text-[11px] text-zinc-500">
                                {secondaryRightText}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}

                {filteredStats.totalExerciseBucketsCount > 10 && (
                  <button
                    type="button"
                    onClick={() => setShowAllRanked(prev => !prev)}
                    className="w-full min-h-[44px] py-3 bg-zinc-900/90 border border-zinc-800/80 rounded-2xl text-xs font-medium text-zinc-400 hover:text-white transition-colors"
                  >
                    {showAllRanked
                      ? 'Mostra meno'
                      : `Mostra tutti (${filteredStats.totalExerciseBucketsCount})`}
                  </button>
                )}
              </div>
            )}
          </section>
        </div>
      )}

      {/* ==================================================================== */}
      {/* MODAL: CONFERMA ELIMINAZIONE SEDUTA                                  */}
      {/* ==================================================================== */}
      <ConfirmDialog
        isOpen={Boolean(sessionToDelete)}
        variant="danger"
        icon={<AlertTriangle className="w-5 h-5" />}
        title="Eliminare seduta?"
        description="L'operazione è definitiva e aggiornerà le statistiche."
        confirmLabel="Elimina"
        cancelLabel="Annulla"
        onCancel={() => setSessionToDelete(null)}
        onConfirm={() => {
          if (!sessionToDelete) return;
          const deletedTitle = sessionToDelete.routineTitle;
          deleteSessionLog(sessionToDelete.id);
          setSessionToDelete(null);
          showToast({
            tone: 'info',
            title: 'Seduta eliminata',
            message: `${deletedTitle} rimossa dallo storico.`
          });
        }}
      >
        {sessionToDelete && (
          <div className="px-3.5 py-3 bg-zinc-950/80 rounded-xl border border-zinc-800/80 space-y-0.5">
            <div className="text-sm font-medium text-zinc-100 truncate">
              {sessionToDelete.routineTitle}
            </div>
            <div className="text-xs text-zinc-500 tabular-nums">
              {formatLocalSessionLongDate(getSessionTimestampMs(sessionToDelete))}{' '}
              · {formatSecsToDuration(sessionToDelete.durationSec)}
            </div>
          </div>
        )}
      </ConfirmDialog>

      {/* ==================================================================== */}
      {/* MODAL: BACKUP & RIPRISTINO                                           */}
      {/* ==================================================================== */}
      <ModalShell
        isOpen={showExportModal}
        onClose={closeBackupModal}
        size="sm"
        placement="center"
        ariaLabel="Backup e ripristino"
        panelClassName="bg-zinc-900 border border-zinc-800 rounded-2xl p-5 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto modal-panel-enter"
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 className="text-base font-semibold text-white">Backup e ripristino</h3>
            <p className="text-xs text-zinc-400 mt-0.5">
              Backup completo versionato (schede, storico, PR, profilo, preferenze e sessione attiva).
            </p>
          </div>
          <ModalCloseButton onClick={closeBackupModal} />
        </div>

        <div className="space-y-2">
          <button
            type="button"
            onClick={handleExport}
            className="w-full min-h-[44px] h-11 bg-zinc-800 hover:bg-zinc-700 text-zinc-100 rounded-xl text-xs font-medium flex items-center justify-center gap-2 border border-zinc-700/60 transition-colors"
          >
            <Download className="w-4 h-4 text-emerald-400" />
            Scarica backup completo (.json)
          </button>

          {exportStatus && (
            <div
              role="status"
              className={`text-xs font-medium rounded-xl px-3 py-2 border ${
                exportStatus.ok
                  ? 'text-emerald-300 bg-emerald-500/10 border-emerald-500/25'
                  : 'text-red-300 bg-red-500/10 border-red-500/25'
              }`}
            >
              {exportStatus.text}
            </div>
          )}
        </div>

        <div className="pt-3 border-t border-zinc-800 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <label className="block text-xs font-medium text-zinc-300">
              Ripristina da file o JSON
            </label>
            <button
              type="button"
              onClick={() => backupFileInputRef.current?.click()}
              className="min-h-[44px] px-3 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-medium flex items-center gap-1.5 border border-zinc-700/60 transition-colors"
            >
              <FileUp className="w-3.5 h-3.5 text-emerald-400" />
              Scegli file .json
            </button>
            <input
              ref={backupFileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleBackupFileSelected}
              className="hidden"
            />
          </div>

          {selectedBackupFileName && (
            <div className="text-[11px] text-zinc-400 truncate">
              File selezionato: <span className="text-zinc-200">{selectedBackupFileName}</span>
            </div>
          )}

          <textarea
            rows={3}
            placeholder="Seleziona un file .json oppure incolla qui il backup..."
            value={importJsonText}
            onChange={e => {
              setImportJsonText(e.target.value);
              setPendingImport(null);
              setImportStatus(null);
            }}
            className="w-full bg-zinc-950 border border-zinc-800 rounded-xl p-2.5 text-xs font-mono text-zinc-200 placeholder:text-zinc-600 resize-none focus:outline-none focus:border-emerald-500"
          />

          {importStatus && (
            <div
              role="alert"
              className={`text-xs font-medium rounded-xl px-3 py-2 border leading-relaxed ${
                importStatus.tone === 'success'
                  ? 'text-emerald-300 bg-emerald-500/10 border-emerald-500/25'
                  : importStatus.tone === 'warning'
                  ? 'text-amber-300 bg-amber-500/10 border-amber-500/25'
                  : importStatus.tone === 'critical'
                  ? 'text-red-200 bg-red-950/60 border-red-500/50'
                  : 'text-red-300 bg-red-500/10 border-red-500/25'
              }`}
            >
              {importStatus.text}
            </div>
          )}

          {pendingImport ? (
            <div className="bg-zinc-950/90 border border-amber-500/35 rounded-xl p-3 space-y-2.5">
              <div className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-white">
                    Backup verificato (
                    {pendingImport.summary.sourceKind === 'legacy_unversioned'
                      ? 'Legacy v0'
                      : pendingImport.summary.sourceKind === 'v1_migrated'
                      ? 'v1 → v2'
                      : `v${pendingImport.summary.schemaVersion}`}
                    )
                  </div>
                  <p className="text-[11px] text-zinc-400 mt-0.5 tabular-nums">
                    Esportato: {new Date(pendingImport.summary.exportedAt).toLocaleString('it-IT')}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-1.5 text-[11px] text-zinc-300 tabular-nums bg-zinc-900/70 rounded-lg p-2 border border-zinc-800/80">
                <span>Schede: <strong>{pendingImport.summary.routinesCount}</strong></span>
                <span>Esercizi: <strong>{pendingImport.summary.variantsCount}</strong></span>
                <span>Sedute: <strong>{pendingImport.summary.sessionsCount}</strong></span>
                <span>Record PR: <strong>{pendingImport.summary.prEntriesCount}</strong></span>
                <span>Attiva: <strong>{pendingImport.summary.hasActiveSession ? 'Sì' : 'No'}</strong></span>
                <span>Progr.: <strong>{pendingImport.summary.hasActiveProgression ? 'Sì' : 'No'}</strong></span>
              </div>

              <p className="text-[11px] text-amber-300/95 leading-snug">
                Confermando, tutti i dati locali correnti verranno sostituiti con quelli del backup.
              </p>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setPendingImport(null);
                    setImportStatus(null);
                  }}
                  className="min-h-[44px] h-11 bg-zinc-800 hover:bg-zinc-700 text-zinc-200 rounded-xl text-xs font-medium transition-colors"
                >
                  Annulla
                </button>
                <button
                  type="button"
                  onClick={handleConfirmImport}
                  className="min-h-[44px] h-11 bg-emerald-500 hover:bg-emerald-400 text-zinc-950 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Sostituisci dati
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={handleVerifyBackup}
              disabled={!importJsonText.trim()}
              className="w-full min-h-[44px] h-11 bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-zinc-950 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition-colors"
            >
              <Upload className="w-4 h-4" />
              Verifica backup prima del ripristino
            </button>
          )}
        </div>
      </ModalShell>
    </div>
  );
};
