import React, { useState, useMemo, useRef } from 'react';
import { useWorkout } from '../context/WorkoutContext';
import {
  CardioUserProfile,
  ExerciseCategory,
  ExerciseLogItem,
  ExerciseVariant,
  WorkoutSessionLog
} from '../types/workout';
import type { ValidatedBackupPayload } from '../utils/backupService';
import { generateWorkoutStatisticsPdf } from '../utils/pdfExport';
import { calculateSessionCalories } from '../utils/calorieCalculator';
import {
  getBodyweightBiomechanics,
  getEffectiveSetVolumeKg
} from '../utils/bodyweight';
import {
  classifyExerciseSemantics,
  ExerciseExternalUnitLabel,
  ExerciseUnitLabel,
  isDynamicBodyweightStrengthName,
  resolveVariantForSemantics
} from '../utils/exerciseSemantics';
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

type TimeFilterOption = 'all' | '7d' | '30d' | '90d' | 'year';
type ExerciseTypeFilterOption =
  | 'all'
  | 'corpo_libero'
  | 'fondamentale'
  | 'metabolico'
  | 'braccia'
  | 'core'
  | 'accessorio'
  | 'funzionale'
  | 'cardio';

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

const isExecutedCardioLog = (
  c?: WorkoutSessionLog['cardioLog'] | null
): c is NonNullable<WorkoutSessionLog['cardioLog']> =>
  Boolean(
    c &&
      c.executionStatus !== 'planned' &&
      c.executionStatus !== 'skipped' &&
      ((c.durationMin || 0) > 0 ||
        (c.caloriesKcal || 0) > 0 ||
        (c.distanceMeters || 0) > 0 ||
        c.executionStatus === 'completed' ||
        c.executionStatus === 'started')
  );

const isExecutedMetconLog = (
  m?: WorkoutSessionLog['metconLog'] | null
): m is NonNullable<WorkoutSessionLog['metconLog']> =>
  Boolean(
    m &&
      ((m.executionStatus === 'planned' && !m.activeTimerStartedAt) ||
      m.executionStatus === 'skipped'
        ? false
        : (m.elapsedTimeSec || 0) > 0 ||
          (m.roundsCompleted || 0) > 0 ||
          (m.partialReps || 0) > 0 ||
          Boolean(m.finishedBeforeCap) ||
          m.executionStatus === 'completed' ||
          m.executionStatus === 'started')
  );

const resolveSessionCaloriesKcal = (
  session: WorkoutSessionLog,
  variants: ExerciseVariant[],
  userProfile: CardioUserProfile
): number =>
  session.estimatedCaloriesKcal ??
  calculateSessionCalories(session, variants, userProfile).totalKcal;

export const WorkoutHistoryView: React.FC = () => {
  const {
    sessionLogs,
    variants,
    variantWeights,
    deleteSessionLog,
    createBackupExport,
    prepareBackupImport,
    commitBackupImport,
    resetAllPRs,
    userProfile
  } = useWorkout();

  const [activeSubTab, setActiveSubTab] = useState<'sedute' | 'statistiche'>('sedute');
  const [expandedLogId, setExpandedLogId] = useState<string | null>(null);
  const [showFiltersPanel, setShowFiltersPanel] = useState(false);
  const [showAllRanked, setShowAllRanked] = useState(false);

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
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [showResetPRsConfirm, setShowResetPRsConfirm] = useState(false);
  const [resetPRsSuccessMsg, setResetPRsSuccessMsg] = useState<string | null>(null);
  const [sessionToDelete, setSessionToDelete] = useState<WorkoutSessionLog | null>(null);

  // Filters state
  const [timeFilter, setTimeFilter] = useState<TimeFilterOption>('all');
  const [exerciseTypeFilter, setExerciseTypeFilter] = useState<ExerciseTypeFilterOption>('all');

  const closeBackupModal = () => {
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
    const outcome = commitBackupImport(pendingImport);
    if (outcome.ok) {
      setPendingImport(null);
      setImportJsonText('');
      setSelectedBackupFileName(null);
      setImportStatus({
        tone: 'success',
        text: 'Backup ripristinato con successo: dati e stato app aggiornati.'
      });
      setTimeout(() => {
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

  const getCategoryForExercise = (ex: ExerciseLogItem): ExerciseCategory => {
    const v = resolveVariantForSemantics(ex.variantId, ex.variantName, variants);
    if (v?.category) return v.category;
    const name = ex.variantName.toLowerCase();
    if (
      name.includes('plank') ||
      name.includes('pallof') ||
      name.includes('crunch') ||
      name.includes('sit-up') ||
      name.includes('hollow') ||
      name.includes('core') ||
      name.includes('addom')
    ) {
      return 'core';
    }
    if (
      name.includes('thruster') ||
      name.includes('wall ball') ||
      name.includes('devil') ||
      name.includes('burpee') ||
      name.includes('box jump') ||
      name.includes('snatch')
    ) {
      return 'funzionale';
    }
    if (
      name.includes('curl') ||
      name.includes('french') ||
      name.includes('tricipiti') ||
      name.includes('bicipiti') ||
      name.includes('pushdown') ||
      name.includes('alzate')
    ) {
      return 'braccia';
    }
    if (
      name.includes('bike') ||
      name.includes('skierg') ||
      name.includes('vogatore') ||
      name.includes('row') ||
      name.includes('tapis') ||
      name.includes('corsa') ||
      name.includes('shuttle') ||
      name.includes('navetta') ||
      name.includes('jump rope') ||
      name.includes('double under')
    ) {
      return 'cardio';
    }
    return ex.isFondamentale ? 'fondamentale' : 'metabolico';
  };

  // Sessions filtered by time
  const timeFilteredSessions = useMemo(() => {
    const now = Date.now();
    return sessionLogs.filter(s => {
      const sessionTime = new Date(s.date).getTime() || s.startTime;
      if (timeFilter === '7d' && now - sessionTime > 7 * 24 * 3600 * 1000) return false;
      if (timeFilter === '30d' && now - sessionTime > 30 * 24 * 3600 * 1000) return false;
      if (timeFilter === '90d' && now - sessionTime > 90 * 24 * 3600 * 1000) return false;
      if (timeFilter === 'year' && now - sessionTime > 365 * 24 * 3600 * 1000) return false;
      return true;
    });
  }, [sessionLogs, timeFilter]);

  // Sessions filtered by both time and activity type for the Diary view and Statistics
  const displayedSessions = useMemo(() => {
    if (exerciseTypeFilter === 'all') return timeFilteredSessions;
    return timeFilteredSessions.filter(s => {
      if (exerciseTypeFilter === 'corpo_libero') {
        const hasBwExercise = s.exerciseLogs.some(ex => {
          const v = resolveVariantForSemantics(ex.variantId, ex.variantName, variants);
          const sem = classifyExerciseSemantics(v || { id: ex.variantId, name: ex.variantName });
          return sem.isDynamicBodyweightStrength && ex.sets.some(set => set.completed);
        });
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
            ex => ex.sets.some(set => set.completed) && getCategoryForExercise(ex) === 'cardio'
          )
        );
      }
      if (exerciseTypeFilter === 'funzionale') {
        return (
          isExecutedMetconLog(s.metconLog) ||
          s.exerciseLogs.some(
            ex => ex.sets.some(set => set.completed) && getCategoryForExercise(ex) === 'funzionale'
          )
        );
      }
    return s.exerciseLogs.some(
      ex => ex.sets.some(set => set.completed) && getCategoryForExercise(ex) === exerciseTypeFilter
    );
  });
}, [timeFilteredSessions, exerciseTypeFilter, variants]);

  // Group displayed sessions by Month & Year
  const groupedSessions = useMemo(() => {
    const groups: { key: string; label: string; sessions: WorkoutSessionLog[] }[] = [];
    const groupMap = new Map<string, { key: string; label: string; sessions: WorkoutSessionLog[] }>();

    displayedSessions.forEach(log => {
      const d = new Date(log.date);
      const valid = !Number.isNaN(d.getTime());
      const key = valid ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}` : 'altre';
      const label = valid
        ? d.toLocaleDateString('it-IT', { month: 'long', year: 'numeric' })
        : 'Altre sedute';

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

  // Aggregated statistics (aligned with displayedSessions)
  const filteredStats = useMemo(() => {
    let totalVolumeKg = 0;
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
    let hrSessionsCount = 0;
    let totalHrSum = 0;
    let overallMaxBpm = 0;

    const exerciseAggregates: Record<
      string,
      {
        variantName: string;
        category: ExerciseCategory;
        isDynamicBodyweightStrength: boolean;
        isWeightedVolumeEligible: boolean;
        hasVerifiableMetadata: boolean;
        defaultUnit: ExerciseVariant['defaultUnit'];
        unitLabel: ExerciseUnitLabel;
        displayExternalUnit: ExerciseExternalUnitLabel;
        isCardio: boolean;
        isCarry: boolean;
        isIsometric: boolean;
        supportsBwUi: boolean;
        totalVolumeKg: number;
        totalMetricAmount: number;
        completedSets: number;
        totalReps: number;
        maxDurationOrReps: number;
        maxWeightKg: number;
        maxExtraWeightKg: number;
      }
    > = {};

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
        totalMetconRounds += s.metconLog.roundsCompleted || 0;
      }

      s.exerciseLogs.forEach(ex => {
        const matchedVariant = resolveVariantForSemantics(ex.variantId, ex.variantName, variants);
        const cat: ExerciseCategory = matchedVariant?.category || getCategoryForExercise(ex);
        const semantics = matchedVariant
          ? classifyExerciseSemantics(matchedVariant)
          : classifyExerciseSemantics({
              id: ex.variantId,
              name: ex.variantName,
              category: cat === 'cardio' ? 'cardio' : undefined
            });
        const isDynamicBw = semantics.isDynamicBodyweightStrength;
        const matchesCategory =
          exerciseTypeFilter === 'all' ||
          (exerciseTypeFilter === 'corpo_libero' ? isDynamicBw : exerciseTypeFilter === cat);
        if (!matchesCategory) return;

        ex.sets.forEach(set => {
          if (set.completed) {
            totalSetsCompleted++;
            const setVol = getEffectiveSetVolumeKg(
              ex,
              set.actualWeight || 0,
              set.actualReps || 0,
              userProfile,
              matchedVariant
            );
            const bio =
              isDynamicBw && semantics.supportsBodyweightBiomechanicsInUi
                ? getBodyweightBiomechanics(
                    matchedVariant || ex.variantName,
                    set.actualWeight || 0,
                    userProfile
                  )
                : null;
            const effectiveLoad = bio ? bio.effectiveLoadKg : (set.actualWeight || 0);
            totalVolumeKg += setVol;

            if (!exerciseAggregates[ex.variantName]) {
              exerciseAggregates[ex.variantName] = {
                variantName: ex.variantName,
                category: cat,
                isDynamicBodyweightStrength: isDynamicBw,
                isWeightedVolumeEligible: semantics.isWeightedVolumeEligible && Boolean(matchedVariant),
                hasVerifiableMetadata: semantics.hasVerifiableMetadata && Boolean(matchedVariant),
                defaultUnit: semantics.defaultUnit,
                unitLabel: semantics.unitLabel,
                displayExternalUnit: semantics.displayExternalUnit,
                isCardio: semantics.isCardio,
                isCarry: semantics.isCarry,
                isIsometric: semantics.isIsometric,
                supportsBwUi: semantics.supportsBodyweightBiomechanicsInUi,
                totalVolumeKg: 0,
                totalMetricAmount: 0,
                completedSets: 0,
                totalReps: 0,
                maxDurationOrReps: 0,
                maxWeightKg: 0,
                maxExtraWeightKg: 0
              };
            }

            const agg = exerciseAggregates[ex.variantName];
            agg.totalVolumeKg += setVol;
            if (semantics.defaultUnit === 'calorie' || semantics.defaultUnit === 'metri') {
              agg.totalMetricAmount += (set.actualWeight || 0) * Math.max(1, set.actualReps || 1);
            }
            agg.completedSets++;
            agg.totalReps += set.actualReps || 0;
            agg.maxDurationOrReps = Math.max(agg.maxDurationOrReps, set.actualReps || 0);
            agg.maxWeightKg = Math.max(agg.maxWeightKg, effectiveLoad);
            agg.maxExtraWeightKg = Math.max(agg.maxExtraWeightKg, set.actualWeight || 0);
          }
        });
      });
    });

    const avgRestSec =
      totalRestPeriodsCount > 0 ? Math.round(totalActualRestSec / totalRestPeriodsCount) : 0;
    const avgHrOverall = hrSessionsCount > 0 ? Math.round(totalHrSum / hrSessionsCount) : 0;
    const avgDurationMin =
      displayedSessions.length > 0
        ? Math.round(totalDurationSec / displayedSessions.length / 60)
        : 0;

    const rankedExercises = Object.values(exerciseAggregates).sort(
      (a, b) => b.totalVolumeKg - a.totalVolumeKg || b.completedSets - a.completedSets
    );

    return {
      sessionsCount: displayedSessions.length,
      totalVolumeKg,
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
      hrSessionsCount,
      avgHrOverall,
      overallMaxBpm,
      rankedExercises
    };
  }, [displayedSessions, exerciseTypeFilter, variants, userProfile]);

  const hasActiveFilters = timeFilter !== 'all' || exerciseTypeFilter !== 'all';
  const activeTimeLabel =
    TIME_OPTIONS.find(t => t.id === timeFilter)?.longLabel || 'Tutto lo storico';
  const activeTypeLabel = TYPE_OPTIONS.find(t => t.id === exerciseTypeFilter)?.label || 'Tutti';

  const resetFilters = () => {
    setTimeFilter('all');
    setExerciseTypeFilter('all');
  };

  const handleExportPdf = async () => {
    try {
      setIsExportingPdf(true);
      await generateWorkoutStatisticsPdf({
        sessionLogs: displayedSessions.length > 0 ? displayedSessions : sessionLogs,
        variants,
        variantWeights,
        userProfile,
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

  const visibleRankedExercises = showAllRanked
    ? filteredStats.rankedExercises
    : filteredStats.rankedExercises.slice(0, 10);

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
            disabled={isExportingPdf || sessionLogs.length === 0}
            className="h-9 px-3 rounded-xl bg-zinc-900 hover:bg-zinc-800 disabled:opacity-40 text-xs font-medium text-zinc-200 flex items-center gap-1.5 border border-zinc-800 transition-colors"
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
            className="h-9 px-3 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-xs font-medium text-zinc-300 flex items-center gap-1.5 border border-zinc-800 transition-colors"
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
            onClick={() => setActiveSubTab('sedute')}
            className={`py-2 text-xs font-semibold rounded-xl transition-all tabular-nums ${
              activeSubTab === 'sedute'
                ? 'bg-emerald-500 text-zinc-950 shadow-sm'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            Diario ({displayedSessions.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('statistiche')}
            className={`py-2 text-xs font-semibold rounded-xl transition-all ${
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
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar py-0.5">
            {TIME_OPTIONS.map(opt => {
              const active = timeFilter === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setTimeFilter(opt.id)}
                  className={`px-2.5 h-8 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-zinc-800 text-white'
                      : 'text-zinc-500 hover:text-zinc-300'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setShowFiltersPanel(prev => !prev)}
            className={`h-8 px-2.5 rounded-lg text-xs font-medium flex items-center gap-1.5 border transition-colors shrink-0 ${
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
                  className="text-xs text-emerald-400 hover:text-emerald-300 font-medium flex items-center gap-1"
                >
                  <RotateCcw className="w-3 h-3" />
                  Azzera
                </button>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {TYPE_OPTIONS.map(opt => {
                const active = exerciseTypeFilter === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setExerciseTypeFilter(opt.id)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-medium transition-colors ${
                      active
                        ? 'bg-emerald-500 text-zinc-950 font-semibold'
                        : 'bg-zinc-950/70 text-zinc-400 hover:text-zinc-200 border border-zinc-800/80'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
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
              className="text-zinc-400 hover:text-white font-medium shrink-0 ml-2"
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

                    const totalKgVolume = log.exerciseLogs.reduce((acc, ex) => {
                      const matchedVar = resolveVariantForSemantics(
                        ex.variantId,
                        ex.variantName,
                        variants
                      );
                      return (
                        acc +
                        ex.sets
                          .filter(s => s.completed)
                          .reduce(
                            (sSum, s) =>
                              sSum +
                              getEffectiveSetVolumeKg(
                                ex,
                                s.actualWeight || 0,
                                s.actualReps || 0,
                                userProfile,
                                matchedVar
                              ),
                            0
                          )
                      );
                    }, 0);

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

                    const dateText = new Date(log.date).toLocaleDateString('it-IT', {
                      weekday: 'short',
                      day: 'numeric',
                      month: 'short'
                    });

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

                          <div className="flex items-center gap-0.5 shrink-0">
                            {hasExpandableDetails && (
                              <button
                                type="button"
                                onClick={() => setExpandedLogId(isExpanded ? null : log.id)}
                                className="w-9 h-9 rounded-xl flex items-center justify-center text-zinc-500 hover:text-zinc-200 hover:bg-zinc-800/70 transition-colors"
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
                              className="w-9 h-9 rounded-xl flex items-center justify-center text-zinc-600 hover:text-red-400 hover:bg-red-500/10 transition-colors"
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
                          ) : isPureMetcon && hasExecutedMetcon && log.metconLog ? (
                            <>
                              <div className="px-3 py-2.5 text-center">
                                <div className="text-[11px] text-zinc-500">Durata</div>
                                <div className="text-sm font-semibold text-white tabular-nums mt-0.5">
                                  {formatSecsToDuration(log.durationSec)}
                                </div>
                              </div>
                              <div className="px-3 py-2.5 text-center">
                                <div className="text-[11px] text-zinc-500">Giri chiusi</div>
                                <div className="text-sm font-semibold text-amber-400 tabular-nums mt-0.5">
                                  {log.metconLog.roundsCompleted}
                                  {log.metconLog.partialReps > 0 ? ` +${log.metconLog.partialReps}` : ''}
                                </div>
                              </div>
                              <div className="px-3 py-2.5 text-center">
                                <div className="text-[11px] text-zinc-500">Formato</div>
                                <div className="text-sm font-semibold text-zinc-200 uppercase truncate mt-0.5">
                                  {log.metconLog.type.replace('_', ' ')}
                                </div>
                              </div>
                            </>
                          ) : (
                            <>
                              <div className="px-3 py-2.5 text-center">
                                <div className="text-[11px] text-zinc-500">Volume</div>
                                <div className="text-sm font-semibold text-emerald-400 tabular-nums mt-0.5">
                                  {totalKgVolume.toLocaleString()} kg
                                </div>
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
                                    const matchedVar = resolveVariantForSemantics(
                                      ex.variantId,
                                      ex.variantName,
                                      variants
                                    );
                                    const cat = matchedVar
                                      ? matchedVar.category
                                      : getCategoryForExercise(ex);
                                    const semantics = matchedVar
                                      ? classifyExerciseSemantics(matchedVar)
                                      : classifyExerciseSemantics({
                                          id: ex.variantId,
                                          name: ex.variantName,
                                          category: cat === 'cardio' ? 'cardio' : undefined
                                        });

                                    return (
                                      <div key={i} className="py-2.5 first:pt-0 last:pb-0 space-y-1.5">
                                        <div className="flex items-baseline justify-between gap-2">
                                          <span className="text-xs font-semibold text-zinc-100 truncate">
                                            {ex.variantName}
                                          </span>
                                          <span className="text-[11px] text-zinc-500 shrink-0">
                                            {semantics.isDynamicBodyweightStrength
                                              ? 'Corpo libero'
                                              : semantics.isIsometric
                                              ? 'Isometria'
                                              : semantics.isCarry
                                              ? 'Carry'
                                              : semantics.isCardio
                                              ? 'Cardio'
                                              : ex.isStandalone
                                              ? 'Extra singolo'
                                              : ex.isFondamentale
                                              ? 'Fondamentale'
                                              : 'Complementare'}
                                          </span>
                                        </div>

                                        <div className="flex flex-wrap gap-x-2 gap-y-1 text-xs font-mono tabular-nums">
                                          {ex.sets.map((s, si) => {
                                            const bio = semantics.isDynamicBodyweightStrength
                                              ? getBodyweightBiomechanics(
                                                  matchedVar || ex.variantName,
                                                  s.actualWeight || 0,
                                                  userProfile
                                                )
                                              : null;
                                            const setDisplay = bio
                                              ? `${
                                                  s.actualWeight > 0
                                                    ? `+${s.actualWeight}kg (${bio.effectiveLoadKg}kg)`
                                                    : `~${bio.effectiveLoadKg}kg`
                                                }×${s.actualReps}`
                                              : semantics.isCardio ||
                                                semantics.defaultUnit === 'metri' ||
                                                semantics.defaultUnit === 'calorie'
                                              ? `${s.actualWeight} ${semantics.unitLabel}${
                                                  s.actualReps > 1 ? ` ×${s.actualReps}` : ''
                                                }`
                                              : semantics.displayExternalUnit === 'kg/lato'
                                              ? `${s.actualWeight} kg/lato×${s.actualReps}`
                                              : semantics.isIsometric
                                              ? `${s.actualWeight > 0 ? `+${s.actualWeight}kg×` : ''}${s.actualReps}s`
                                              : !matchedVar && !semantics.hasVerifiableMetadata
                                              ? `${s.actualWeight > 0 ? `${s.actualWeight} · ` : ''}${s.actualReps} rip`
                                              : semantics.defaultUnit === 'ripetizioni'
                                              ? `${s.actualWeight > 0 ? `+${s.actualWeight}kg×` : ''}${s.actualReps} rip`
                                              : `${s.actualWeight}kg×${s.actualReps}`;

                                            return (
                                              <span
                                                key={si}
                                                className={
                                                  s.completed
                                                    ? 'text-emerald-400/95'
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
                                      </div>
                                    );
                                  })}
                                </div>
                              </div>
                            )}

                            {/* Metcon Details */}
                            {hasExecutedMetcon && log.metconLog && (
                              <div className="px-4 py-3 space-y-2">
                                <div className="flex items-baseline justify-between gap-2">
                                  <span className="text-xs font-semibold text-amber-400 truncate">
                                    Metcon · {log.metconLog.title}
                                  </span>
                                  <span className="text-xs font-mono text-zinc-300 shrink-0 tabular-nums">
                                    {log.metconLog.roundsCompleted} giri
                                    {log.metconLog.partialReps > 0
                                      ? ` +${log.metconLog.partialReps}`
                                      : ''}
                                  </span>
                                </div>

                                {log.metconLog.movements && log.metconLog.movements.length > 0 && (
                                  <div className="space-y-1">
                                    {log.metconLog.movements.map((m, mi) => (
                                      <div
                                        key={mi}
                                        className="flex items-baseline justify-between gap-2 text-xs"
                                      >
                                        <span className="text-zinc-300 truncate">{m.name}</span>
                                        <span className="font-mono text-zinc-400 shrink-0 tabular-nums">
                                          {m.repsOrDist}
                                          {m.weightKg ? ` · ${m.weightKg}kg` : ''}
                                          {m.caloriesKcal ? ` · ${m.caloriesKcal} kcal` : ''}
                                          {m.distanceMeters ? ` · ${m.distanceMeters}m` : ''}
                                        </span>
                                      </div>
                                    ))}
                                  </div>
                                )}

                                {log.metconLog.sensations && (
                                  <p className="text-xs text-zinc-400 italic pt-1">
                                    "{log.metconLog.sensations}"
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
                <div className="text-2xl font-semibold text-emerald-400 tabular-nums tracking-tight mt-1">
                  {filteredStats.totalVolumeKg >= 1000
                    ? `${(filteredStats.totalVolumeKg / 1000).toFixed(1)} t`
                    : `${filteredStats.totalVolumeKg.toLocaleString()} kg`}
                </div>
                <div className="text-[11px] text-zinc-500 tabular-nums mt-0.5">
                  {filteredStats.totalVolumeKg.toLocaleString()} kg · {filteredStats.totalSetsCompleted} serie
                </div>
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
                        {filteredStats.totalMetconRounds} round
                      </div>
                      <div className="text-[11px] text-zinc-500">Giri completati</div>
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

          {/* Exercise Leaderboard (Clean Tabular Hairline Rows) */}
          <section className="space-y-2">
            <div className="flex items-baseline justify-between px-1">
              <h2 className="text-xs font-semibold text-zinc-400">
                Carichi & Volume per Esercizio
              </h2>
              <span className="text-[11px] text-zinc-600 tabular-nums">
                {filteredStats.rankedExercises.length} esercizi
              </span>
            </div>

            <div className="bg-zinc-900/90 border border-zinc-800/80 rounded-2xl overflow-hidden">
              {filteredStats.rankedExercises.length === 0 ? (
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
              ) : (
                <>
                  <div className="divide-y divide-zinc-800/60">
                    {visibleRankedExercises.map((ex, idx) => (
                      <div
                        key={ex.variantName}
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
                            <div className="text-[11px] text-zinc-500 truncate mt-0.5 tabular-nums">
                              {ex.completedSets} serie · {ex.totalReps} {ex.isIsometric ? 's' : 'rip'} ·{' '}
                              {ex.isDynamicBodyweightStrength ? 'Corpo libero' : CATEGORY_LABELS[ex.category]}
                            </div>
                          </div>
                        </div>

                        <div className="text-right shrink-0 tabular-nums">
                          <div className="text-sm font-semibold text-emerald-400">
                            {ex.isCardio || ex.defaultUnit === 'metri' || ex.defaultUnit === 'calorie'
                              ? `${ex.maxExtraWeightKg} ${ex.unitLabel}`
                              : ex.isIsometric
                              ? ex.maxExtraWeightKg > 0
                                ? `+${ex.maxExtraWeightKg} kg · ${ex.maxDurationOrReps} s`
                                : `${ex.maxDurationOrReps} s`
                              : ex.isCarry
                              ? `${ex.maxExtraWeightKg} ${ex.unitLabel}`
                              : ex.isDynamicBodyweightStrength && ex.supportsBwUi
                              ? `${ex.maxWeightKg} kg${ex.maxExtraWeightKg > 0 ? ` (+${ex.maxExtraWeightKg})` : ''}`
                              : ex.displayExternalUnit === 'kg/lato' && ex.isWeightedVolumeEligible
                              ? `${ex.maxExtraWeightKg} kg/lato`
                              : ex.isWeightedVolumeEligible
                              ? `${ex.maxWeightKg} kg`
                              : !ex.hasVerifiableMetadata
                              ? ex.maxExtraWeightKg > 0
                                ? `${ex.maxExtraWeightKg} · ${ex.maxDurationOrReps} rip`
                                : `${ex.maxDurationOrReps} rip`
                              : ex.maxExtraWeightKg > 0
                              ? `${ex.maxExtraWeightKg} kg`
                              : `${ex.maxDurationOrReps} rip`}
                          </div>
                          <div className="text-[11px] text-zinc-500">
                            {ex.defaultUnit === 'calorie'
                              ? `${ex.totalMetricAmount.toLocaleString()} cal tot`
                              : ex.defaultUnit === 'metri'
                              ? `${ex.totalMetricAmount.toLocaleString()} m tot`
                              : ex.isIsometric
                              ? `${ex.totalReps.toLocaleString()} s tot`
                              : !ex.isWeightedVolumeEligible
                              ? ex.isCarry
                                ? `${ex.completedSets} serie`
                                : `${ex.totalReps.toLocaleString()} rip tot`
                              : `${ex.totalVolumeKg.toLocaleString()} ${
                                  ex.displayExternalUnit === 'kg/lato' ? 'kg/lato' : 'kg'
                                } vol`}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>

                  {filteredStats.rankedExercises.length > 10 && (
                    <button
                      type="button"
                      onClick={() => setShowAllRanked(prev => !prev)}
                      className="w-full py-3 border-t border-zinc-800/70 text-xs font-medium text-zinc-400 hover:text-white transition-colors"
                    >
                      {showAllRanked
                        ? 'Mostra meno'
                        : `Mostra tutti (${filteredStats.rankedExercises.length})`}
                    </button>
                  )}
                </>
              )}
            </div>
          </section>
        </div>
      )}

      {/* ==================================================================== */}
      {/* MODAL: CONFERMA ELIMINAZIONE SEDUTA                                  */}
      {/* ==================================================================== */}
      {sessionToDelete && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-150"
          onClick={() => setSessionToDelete(null)}
        >
          <div
            className="bg-zinc-900 border border-zinc-800 rounded-2xl p-5 w-full max-w-sm shadow-2xl space-y-4"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-red-500/10 text-red-400 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h3 className="text-base font-semibold text-white">Eliminare seduta?</h3>
                <p className="text-xs text-zinc-400 mt-0.5">
                  L'operazione è definitiva e aggiornerà le statistiche.
                </p>
              </div>
            </div>

            <div className="px-3.5 py-3 bg-zinc-950/80 rounded-xl border border-zinc-800/80 space-y-0.5">
              <div className="text-sm font-medium text-zinc-100 truncate">
                {sessionToDelete.routineTitle}
              </div>
              <div className="text-xs text-zinc-500 tabular-nums">
                {new Date(sessionToDelete.date).toLocaleDateString('it-IT', {
                  day: 'numeric',
                  month: 'long',
                  year: 'numeric'
                })}{' '}
                · {formatSecsToDuration(sessionToDelete.durationSec)}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setSessionToDelete(null)}
                className="h-11 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 font-medium text-xs transition-colors"
              >
                Annulla
              </button>
              <button
                type="button"
                onClick={() => {
                  deleteSessionLog(sessionToDelete.id);
                  setSessionToDelete(null);
                }}
                className="h-11 rounded-xl bg-red-600 hover:bg-red-500 text-white font-semibold text-xs flex items-center justify-center gap-1.5 transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Elimina
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* MODAL: BACKUP & RIPRISTINO                                           */}
      {/* ==================================================================== */}
      {showExportModal && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-150"
          onClick={closeBackupModal}
        >
          <div
            className="bg-zinc-900 border border-zinc-800 rounded-2xl p-5 w-full max-w-sm shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-base font-semibold text-white">Backup e ripristino</h3>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Backup completo versionato (schede, storico, PR, profilo, preferenze e sessione attiva).
                </p>
              </div>
              <button
                type="button"
                onClick={closeBackupModal}
                className="w-8 h-8 rounded-lg flex items-center justify-center text-zinc-500 hover:text-white hover:bg-zinc-800 transition-colors"
                aria-label="Chiudi"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2">
              <button
                type="button"
                onClick={handleExport}
                className="w-full h-11 bg-zinc-800 hover:bg-zinc-700 text-zinc-100 rounded-xl text-xs font-medium flex items-center justify-center gap-2 border border-zinc-700/60 transition-colors"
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
                  className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-[11px] font-medium flex items-center gap-1.5 border border-zinc-700/60 transition-colors"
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
                        Backup verificato ({pendingImport.summary.sourceKind === 'legacy_unversioned' ? 'Legacy v0' : `v${pendingImport.summary.schemaVersion}`})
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
                      className="h-10 bg-zinc-800 hover:bg-zinc-700 text-zinc-200 rounded-xl text-xs font-medium transition-colors"
                    >
                      Annulla
                    </button>
                    <button
                      type="button"
                      onClick={handleConfirmImport}
                      className="h-10 bg-emerald-500 hover:bg-emerald-400 text-zinc-950 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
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
                  className="w-full h-11 bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-zinc-950 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition-colors"
                >
                  <Upload className="w-4 h-4" />
                  Verifica backup prima del ripristino
                </button>
              )}
            </div>

            <div className="pt-3 border-t border-zinc-800 space-y-2">
              <button
                type="button"
                onClick={() => setShowResetPRsConfirm(true)}
                className="w-full h-10 bg-red-500/10 hover:bg-red-500/15 border border-red-500/20 text-red-400 rounded-xl text-xs font-medium flex items-center justify-center gap-2 transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Azzera tutti i record (PR)
              </button>

              {resetPRsSuccessMsg && (
                <div className="text-xs text-emerald-400 font-medium text-center">
                  {resetPRsSuccessMsg}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* MODAL: CONFERMA AZZERAMENTO PR                                       */}
      {/* ==================================================================== */}
      {showResetPRsConfirm && (
        <div
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-150"
          onClick={() => setShowResetPRsConfirm(false)}
        >
          <div
            className="bg-zinc-900 border border-zinc-800 rounded-2xl p-5 w-full max-w-sm shadow-2xl space-y-4"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-red-500/10 text-red-400 flex items-center justify-center shrink-0">
                <RotateCcw className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-semibold text-white">Azzerare tutti i PR?</h3>
                <p className="text-xs text-zinc-400 mt-1 leading-relaxed">
                  Tutti i record personali e i carichi massimi verranno reimpostati a{' '}
                  <span className="text-red-400 font-medium">0 kg</span>.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setShowResetPRsConfirm(false)}
                className="h-11 bg-zinc-800 hover:bg-zinc-700 text-zinc-200 rounded-xl text-xs font-medium transition-colors"
              >
                Annulla
              </button>
              <button
                type="button"
                onClick={() => {
                  resetAllPRs();
                  setShowResetPRsConfirm(false);
                  setResetPRsSuccessMsg('Tutti i record sono stati azzerati a 0 kg.');
                  setTimeout(() => setResetPRsSuccessMsg(null), 3500);
                }}
                className="h-11 bg-red-600 hover:bg-red-500 text-white font-semibold rounded-xl text-xs transition-colors"
              >
                Azzera PR
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
