import React, { useState, useMemo, useEffect, useId } from 'react';
import { useWorkout } from '../context/WorkoutContext';
import {
  PROGRESSION_PROGRAMS,
  getProgressionProgramById,
  roundToGymIncrement,
  computeWorkingReferenceMax,
  getEffectiveRoundingStep,
  formatBlocksCompact,
  formatBlocksWithKg,
  resolveEffectiveDayPrescription,
  formatTidowWeeklyDistributionLabel,
  TIDOW_THIRD_DAY_LIGHTEN_PERCENT_POINTS
} from '../data/progressionPrograms';
import {
  ProgressionApproachId,
  ProgressionLiftGoal,
  TidowWeeklyDistribution
} from '../types/workout';
import {
  classifyExerciseSemantics,
  isVariantArchived,
  isVariantProgressionEligible,
  resolveVariantForSemantics
} from '../utils/exerciseSemantics';
import {
  calculateHistoricalEpley1RM,
  getBestEstimated1RMFromStats
} from '../utils/weightStats';
import { EditableNumberInput } from './EditableNumberInput';
import { ModalCloseButton, ModalShell } from './ui/ModalShell';
import { ConfirmDialog } from './ui/ConfirmDialog';
import {
  X,
  TrendingUp,
  Check,
  Play,
  Target,
  Search,
  Plus,
  Minus,
  Trash2,
  ChevronDown,
  AlertTriangle,
  Calendar,
  Sparkles,
  RotateCcw
} from 'lucide-react';

interface ProgressionModalProps {
  isOpen: boolean;
  mode: 'setup' | 'overview' | 'restart';
  onClose: () => void;
  onStartSession?: () => void;
}

const POPULAR_LIFT_IDS = [
  'back_squat',
  'panca_piana',
  'military_press',
  'stacco_rumeno_bilanciere',
  'rematore_panca_tbar',
  'hip_thrust',
  'front_squat',
  'panca_manubri'
];

export const ProgressionModal: React.FC<ProgressionModalProps> = ({
  isOpen,
  mode,
  onClose,
  onStartSession
}) => {
  const titleId = useId();
  const {
    variants,
    variantWeights,
    activeProgression,
    startProgressionPlan,
    updateProgressionPlan,
    stopProgressionPlan,
    startProgressionSession,
    getLastRecordedWeightForVariant,
    prsResetAt,
    userProfile
  } = useWorkout();

  const getLiftSemantics = (variantId: string, variantName?: string) => {
    const found = resolveVariantForSemantics(variantId, variantName, variants);
    return classifyExerciseSemantics(found);
  };

  // Compute smart starting 1RM estimate for any progression-eligible variant
  const buildLiftGoalFromVariant = (variantId: string): ProgressionLiftGoal | null => {
    const v = variants.find(item => item.id === variantId);
    if (!v || isVariantArchived(v)) return null;
    const semantics = classifyExerciseSemantics(v);
    if (!semantics.isProgressionEligible) return null;

    const stats = variantWeights[variantId];
    const isPerSide = semantics.defaultUnit === 'kg_lato';
    const defaultStepKg = v.suggestedStepKg || (v.equipment === 'bilanciere' ? 2.5 : 2);

    let est1RM = getBestEstimated1RMFromStats(stats, v, userProfile, prsResetAt);

    if (est1RM <= 0) {
      const lastW = getLastRecordedWeightForVariant(v.id, v.name);
      est1RM =
        lastW > 0
          ? calculateHistoricalEpley1RM(lastW, 5)
          : isPerSide
          ? 24
          : 60;
    }

    const fallbackBase = isPerSide ? 24 : 60;
    const minBase = isPerSide ? 4 : 10;
    const base1RM = Math.max(minBase, roundToGymIncrement(est1RM || fallbackBase, 0.5));
    const effectiveStep = getEffectiveRoundingStep(base1RM, defaultStepKg, 'auto');
    const defaultTarget = roundToGymIncrement(base1RM * 1.1, effectiveStep);

    return {
      variantId: v.id,
      variantName: v.name,
      current1RM: base1RM,
      target1RM: Math.max(Math.round((base1RM + effectiveStep) * 100) / 100, defaultTarget),
      stepKg: defaultStepKg,
      roundingMode: 'auto'
    };
  };

  // --- MODAL VIEW MODE ('setup' | 'overview' | 'restart') ---
  const [internalMode, setInternalMode] = useState<'setup' | 'overview' | 'restart'>(mode);

  // --- SETUP / RESTART MODE STATE ---
  const [selectedApproachId, setSelectedApproachId] =
    useState<ProgressionApproachId>('tidow_distribuito');
  const [daysPerWeek, setDaysPerWeek] = useState<number>(2);
  const [weeklyDistribution, setWeeklyDistribution] = useState<TidowWeeklyDistribution>('uniform');
  const [durationWeeks, setDurationWeeks] = useState<number>(12);
  const [selectedLifts, setSelectedLifts] = useState<ProgressionLiftGoal[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [pickerFilter, setPickerFilter] = useState<'all' | 'fondamentale'>('all');
  const [showExercisePicker, setShowExercisePicker] = useState(false);
  const [showProgramPreview, setShowProgramPreview] = useState(false);

  // --- OVERVIEW MODE STATE ---
  const [overviewTab, setOverviewTab] = useState<'obiettivi' | 'calendario'>('obiettivi');
  const [previewLiftIdx, setPreviewLiftIdx] = useState<number>(0);
  const [confirmStop, setConfirmStop] = useState(false);

  // Build pre-populated restart goals from the active/completed progression (omitting legacy non-eligible lifts)
  const initRestartFromActivePlan = () => {
    if (!activeProgression) return;
    const prog = getProgressionProgramById(activeProgression.approachId);
    setSelectedApproachId(activeProgression.approachId);
    setDaysPerWeek(activeProgression.daysPerWeek);
    setWeeklyDistribution(
      activeProgression.approachId === 'tidow_distribuito' && activeProgression.weeklyDistribution
        ? activeProgression.weeklyDistribution
        : 'uniform'
    );
    setDurationWeeks(Math.min(prog.totalWeeks, Math.max(2, activeProgression.totalWeeks)));

    const restartedLifts: ProgressionLiftGoal[] = activeProgression.lifts
      .filter(prevLift => getLiftSemantics(prevLift.variantId, prevLift.variantName).isProgressionEligible)
      .map(prevLift => {
        const candidateBase =
          prevLift.latestEstimated1RM && prevLift.latestEstimated1RM > prevLift.current1RM
            ? prevLift.latestEstimated1RM
            : prevLift.target1RM > prevLift.current1RM
            ? prevLift.target1RM
            : prevLift.current1RM;

        const liftSem = getLiftSemantics(prevLift.variantId, prevLift.variantName);
        const minBase = liftSem.defaultUnit === 'kg_lato' ? 1 : 5;
        const suggestedBase = Math.max(minBase, roundToGymIncrement(candidateBase, 0.5));
        const effectiveStep = getEffectiveRoundingStep(
          suggestedBase,
          prevLift.stepKg,
          prevLift.roundingMode || 'auto'
        );
        const suggestedTarget = roundToGymIncrement(suggestedBase * 1.05, effectiveStep);

        return {
          variantId: prevLift.variantId,
          variantName: prevLift.variantName,
          current1RM: suggestedBase,
          target1RM: Math.max(Math.round((suggestedBase + effectiveStep) * 100) / 100, suggestedTarget),
          stepKg: prevLift.stepKg,
          roundingMode: prevLift.roundingMode || 'auto'
        };
      });

    setSelectedLifts(restartedLifts);
    setSearchQuery('');
    setShowExercisePicker(false);
    setConfirmStop(false);
  };

  // Sync internalMode and initialize form defaults whenever modal opens
  useEffect(() => {
    if (!isOpen) return;
    setInternalMode(mode);

    if (mode === 'restart' && activeProgression) {
      initRestartFromActivePlan();
    } else if (mode === 'setup') {
      const defaultProg = getProgressionProgramById('tidow_distribuito');
      setSelectedApproachId(defaultProg.id);
      setDaysPerWeek(defaultProg.defaultDaysPerWeek);
      setWeeklyDistribution('uniform');
      setDurationWeeks(defaultProg.totalWeeks);
      const defaults = ['back_squat', 'panca_piana']
        .map(id => buildLiftGoalFromVariant(id))
        .filter((x): x is ProgressionLiftGoal => x !== null);
      setSelectedLifts(defaults);
      setSearchQuery('');
      setShowExercisePicker(false);
      setConfirmStop(false);
    } else {
      setConfirmStop(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, mode]);

  // Keep previewLiftIdx in bounds if lifts list changes
  useEffect(() => {
    if (activeProgression && previewLiftIdx >= activeProgression.lifts.length) {
      setPreviewLiftIdx(0);
    }
  }, [activeProgression, previewLiftIdx]);

  const selectedProgram = useMemo(
    () => getProgressionProgramById(selectedApproachId),
    [selectedApproachId]
  );

  const activeProgram = useMemo(
    () => (activeProgression ? getProgressionProgramById(activeProgression.approachId) : null),
    [activeProgression]
  );

  const popularVariants = useMemo(() => {
    const byId = POPULAR_LIFT_IDS.map(id => variants.find(v => v.id === id)).filter(
      (v): v is NonNullable<typeof v> =>
        Boolean(v && !isVariantArchived(v) && isVariantProgressionEligible(v))
    );
    if (byId.length >= 4) return byId;
    return variants
      .filter(
        v =>
          !isVariantArchived(v) &&
          isVariantProgressionEligible(v) &&
          v.category === 'fondamentale'
      )
      .slice(0, 8);
  }, [variants]);

  const filteredSearchVariants = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = variants.filter(v => {
      if (isVariantArchived(v) || !isVariantProgressionEligible(v)) return false;
      if (pickerFilter === 'fondamentale') return v.category === 'fondamentale';
      return true;
    });
    if (!q) return list.slice(0, 30);
    return list
      .filter(
        v =>
          v.name.toLowerCase().includes(q) ||
          v.muscleGroup.toLowerCase().includes(q) ||
          v.equipment.toLowerCase().includes(q)
      )
      .slice(0, 35);
  }, [variants, searchQuery, pickerFilter]);

  const effectiveDurationWeeks = Math.min(
    selectedProgram.totalWeeks,
    Math.max(2, Math.round(durationWeeks || selectedProgram.totalWeeks))
  );

  const durationPresets = useMemo(() => {
    const maxW = selectedProgram.totalWeeks;
    const candidates =
      maxW >= 12
        ? [4, 5, 6, 8, 12]
        : maxW === 8
        ? [4, 5, 6, 8]
        : maxW === 6
        ? [3, 4, 5, 6]
        : [3, 4, 6, maxW];
    return Array.from(new Set(candidates.filter(w => w >= 2 && w <= maxW)));
  }, [selectedProgram.totalWeeks]);

  const isOverview = internalMode === 'overview' && Boolean(activeProgression && activeProgram);
  const isRestartMode = internalMode === 'restart';

  const legacyIneligibleLifts = activeProgression
    ? activeProgression.lifts.filter(l => !getLiftSemantics(l.variantId, l.variantName).isProgressionEligible)
    : [];

  const switchOverviewToRestart = () => {
    initRestartFromActivePlan();
    setInternalMode('restart');
  };

  const toggleLiftInSetup = (variantId: string) => {
    const exists = selectedLifts.some(l => l.variantId === variantId);
    if (exists) {
      setSelectedLifts(prev => prev.filter(l => l.variantId !== variantId));
    } else {
      const goal = buildLiftGoalFromVariant(variantId);
      if (goal) setSelectedLifts(prev => [...prev, goal]);
    }
  };

  const updateSetupLift = (variantId: string, patch: Partial<ProgressionLiftGoal>) => {
    setSelectedLifts(prev =>
      prev.map(l => (l.variantId === variantId ? { ...l, ...patch } : l))
    );
  };

  const handleCreatePlan = (launchImmediately: boolean) => {
    if (selectedLifts.length === 0) return;
    const created = startProgressionPlan({
      approachId: selectedApproachId,
      daysPerWeek,
      durationWeeks: effectiveDurationWeeks,
      ...(selectedApproachId === 'tidow_distribuito' ? { weeklyDistribution } : {}),
      lifts: selectedLifts
    });
    if (launchImmediately) {
      startProgressionSession(1, 1, created);
      onClose();
      onStartSession?.();
    } else {
      onClose();
    }
  };

  const handleAdjustAllReferenceLoads = (deltaKg: number) => {
    if (!activeProgression) return;
    updateProgressionPlan(prev => ({
      ...prev,
      lifts: prev.lifts.map(l => {
        const liftSem = getLiftSemantics(l.variantId, l.variantName);
        if (!liftSem.isProgressionEligible) return l;
        const minBase = liftSem.defaultUnit === 'kg_lato' ? 1 : 5;
        const nextCurrent = Math.max(minBase, Math.round((l.current1RM + deltaKg) * 2) / 2);
        return {
          ...l,
          current1RM: nextCurrent,
          target1RM: Math.max(nextCurrent, l.target1RM)
        };
      })
    }));
  };

  const handleUpdateOverviewDuration = (newTotalWeeks: number) => {
    if (!activeProgression || !activeProgram) return;
    const cleanWeeks = Math.min(activeProgram.totalWeeks, Math.max(2, Math.round(newTotalWeeks)));
    updateProgressionPlan(prev => {
      const hasFinishedFinalSlot = prev.completedSessions.some(
        c => c.weekNumber === cleanWeeks && c.dayInWeek === prev.daysPerWeek
      );
      if (cleanWeeks < prev.currentWeek || hasFinishedFinalSlot) {
        return {
          ...prev,
          totalWeeks: cleanWeeks,
          currentWeek: cleanWeeks,
          currentDayInWeek: prev.daysPerWeek,
          status: hasFinishedFinalSlot || prev.currentWeek > cleanWeeks ? 'completed' : prev.status
        };
      }
      if (prev.status === 'completed' && cleanWeeks > prev.totalWeeks) {
        return {
          ...prev,
          totalWeeks: cleanWeeks,
          currentWeek: Math.min(cleanWeeks, prev.totalWeeks + 1),
          currentDayInWeek: 1,
          status: 'active'
        };
      }
      return {
        ...prev,
        totalWeeks: cleanWeeks
      };
    });
  };

  return (
    <>
      <ConfirmDialog
        isOpen={isOpen && confirmStop}
        variant="danger"
        title="Interrompere la progressione?"
        description="Le sedute già concluse resteranno salvate nello storico."
        confirmLabel="Sì, Interrompi"
        cancelLabel="Annulla"
        onCancel={() => setConfirmStop(false)}
        onConfirm={() => {
          stopProgressionPlan();
          setConfirmStop(false);
          onClose();
        }}
      />

      <ModalShell
        isOpen={isOpen}
        onClose={onClose}
        role="dialog"
        ariaLabelledBy={titleId}
        size="lg"
        placement="bottom-sm-center"
        panelClassName="bg-zinc-950 border-t sm:border border-zinc-800 rounded-t-3xl sm:rounded-3xl w-full max-h-[92dvh] flex flex-col shadow-2xl overflow-hidden sheet-panel-enter"
      >
        <div
          aria-hidden="true"
          className="sm:hidden w-10 h-1 bg-zinc-700 rounded-full mx-auto mt-2.5 shrink-0"
        />

        {/* Modal Header */}
        <div className="px-4 py-3.5 border-b border-zinc-800/90 bg-zinc-900/90 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/15 text-emerald-400 flex items-center justify-center shrink-0">
              {isRestartMode ? <RotateCcw className="w-4 h-4" /> : <TrendingUp className="w-4 h-4" />}
            </div>
            <div className="min-w-0">
              <h2 id={titleId} className="text-base font-semibold text-white truncate">
                {isOverview
                  ? activeProgression!.approachName
                  : isRestartMode
                  ? 'Ricomincia con Nuovi Carichi'
                  : 'Configura Progressione'}
              </h2>
              <p className="text-xs text-zinc-400 truncate">
                {isOverview
                  ? activeProgression!.status === 'completed'
                    ? `Ciclo di ${activeProgression!.totalWeeks} settimane completato · ${activeProgression!.daysPerWeek} sedute/sett.`
                    : `Settimana ${activeProgression!.currentWeek}/${activeProgression!.totalWeeks} · ${activeProgression!.daysPerWeek} sedute/sett.`
                  : isRestartMode
                  ? 'Aggiorna carichi e durata per avviare il nuovo ciclo dalla Sett. 1'
                  : 'Fissa durata, obiettivi di carico e segui volumi guidati'}
              </p>
            </div>
          </div>

          <ModalCloseButton onClick={onClose} ariaLabel="Chiudi" />
        </div>

        {/* ================================================================ */}
        {/* MODE A: OVERVIEW & ROADMAP OF ACTIVE PROGRESSION                 */}
        {/* ================================================================ */}
        {isOverview && activeProgression && activeProgram ? (
          <>
            {/* Inner Tab Switcher */}
            <div className="px-4 pt-3 pb-2 bg-zinc-950 border-b border-zinc-800/70 shrink-0">
              <div className="grid grid-cols-2 bg-zinc-900 p-1 rounded-xl border border-zinc-800">
                <button
                  type="button"
                  onClick={() => setOverviewTab('obiettivi')}
                  className={`py-2 rounded-lg text-xs font-semibold transition-all ${
                    overviewTab === 'obiettivi'
                      ? 'bg-emerald-500 text-zinc-950'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  Obiettivi & Carichi
                </button>
                <button
                  type="button"
                  onClick={() => setOverviewTab('calendario')}
                  className={`py-2 rounded-lg text-xs font-semibold transition-all ${
                    overviewTab === 'calendario'
                      ? 'bg-emerald-500 text-zinc-950'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  Piano Sett. 1–{activeProgression.totalWeeks}
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
              {overviewTab === 'obiettivi' ? (
                <>
                  {/* Legacy Non-Eligible Lifts Non-Destructive Warning Banner */}
                  {legacyIneligibleLifts.length > 0 && (
                    <div className="rounded-2xl p-3.5 bg-amber-950/30 border border-amber-500/40 flex items-start gap-2.5">
                      <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                      <div className="min-w-0 space-y-1">
                        <div className="text-xs font-semibold text-amber-200">
                          Piano legacy con esercizi non compatibili con % 1RM
                        </div>
                        <p className="text-[11px] text-amber-200/80 leading-relaxed">
                          Alcuni esercizi salvati in precedenza (es. corpo libero, isometrici o cardio) non usano percentuali sul 1RM. I tuoi dati storici restano intatti; puoi avviare un nuovo ciclo con soli carichi esterni ponderabili.
                        </p>
                      </div>
                    </div>
                  )}

                  {/* Cycle Completed CTA Banner */}
                  {activeProgression.status === 'completed' && (
                    <div className="rounded-2xl p-3.5 bg-emerald-950/30 border border-emerald-500/40 space-y-2.5">
                      <div className="flex items-start gap-2.5">
                        <Check className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5 stroke-[3]" />
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-white">
                            Ciclo di {activeProgression.totalWeeks} settimane terminato
                          </div>
                          <p className="text-[11px] text-zinc-300 mt-0.5 leading-relaxed">
                            La progressione si è conclusa alla settimana {activeProgression.totalWeeks}. Imposta i nuovi carichi base e obiettivo per ricominciare.
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={switchOverviewToRestart}
                        className="w-full h-11 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-bold text-xs uppercase tracking-wider flex items-center justify-center gap-2 transition-colors"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Ricomincia con nuovi carichi</span>
                      </button>
                    </div>
                  )}

                  {/* Adaptive Coach Feedback from Last Completed Session */}
                  {activeProgression.lastFeedback && (
                    <div
                      className={`rounded-2xl p-3.5 border space-y-2.5 ${
                        activeProgression.lastFeedback.tone === 'positive'
                          ? 'bg-emerald-950/25 border-emerald-500/30'
                          : activeProgression.lastFeedback.tone === 'caution'
                          ? 'bg-amber-950/25 border-amber-500/30'
                          : 'bg-zinc-900 border-zinc-800'
                      }`}
                    >
                      <div className="flex items-start gap-2.5">
                        <Sparkles
                          className={`w-4 h-4 shrink-0 mt-0.5 ${
                            activeProgression.lastFeedback.tone === 'positive'
                              ? 'text-emerald-400'
                              : activeProgression.lastFeedback.tone === 'caution'
                              ? 'text-amber-400'
                              : 'text-cyan-400'
                          }`}
                        />
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-white">
                            {activeProgression.lastFeedback.message}
                          </div>
                          <p className="text-[11px] text-zinc-400 mt-0.5 leading-relaxed">
                            {activeProgression.lastFeedback.suggestion}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => handleAdjustAllReferenceLoads(-2.5)}
                          className="flex-1 py-2 px-2.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-[11px] font-medium text-zinc-200 transition-colors"
                        >
                          Alleggerisci (-2,5)
                        </button>
                        <button
                          type="button"
                          onClick={() => handleAdjustAllReferenceLoads(+2.5)}
                          className="flex-1 py-2 px-2.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-[11px] font-medium text-emerald-300 transition-colors"
                        >
                          Incrementa (+2,5)
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Editable Lifts & Quantitative Targets */}
                  <div className="space-y-2.5">
                    <div className="flex items-baseline justify-between">
                      <h3 className="text-xs font-semibold text-zinc-400">
                        Alzate e obiettivi quantitativi
                      </h3>
                      <span className="text-[11px] text-zinc-500 tabular-nums">
                        {activeProgression.completedSessions.length} /{' '}
                        {activeProgression.totalWeeks * activeProgression.daysPerWeek} sedute
                      </span>
                    </div>

                    <div className="space-y-2.5">
                      {activeProgression.lifts.map(lift => {
                        const liftSem = getLiftSemantics(lift.variantId, lift.variantName);
                        const unitLabel = liftSem.displayExternalUnit;
                        const deltaGoal = Math.round((lift.target1RM - lift.current1RM) * 10) / 10;
                        const activeRoundingMode = lift.roundingMode || 'auto';
                        const activeAutoStep = getEffectiveRoundingStep(
                          Math.max(lift.current1RM, lift.target1RM),
                          lift.stepKg,
                          'auto'
                        );

                        const liftVariant = variants.find(v => v.id === lift.variantId);
                        const isArchivedLift = Boolean(liftVariant && isVariantArchived(liftVariant));

                        if (!liftSem.isProgressionEligible) {
                          return (
                            <div
                              key={lift.variantId}
                              className="bg-zinc-900/90 border border-amber-500/30 rounded-2xl p-3.5 space-y-1.5"
                            >
                              <div className="flex items-baseline justify-between gap-2">
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <span className="text-sm font-semibold text-white truncate">
                                    {lift.variantName}
                                  </span>
                                  {isArchivedLift && (
                                    <span className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-[10px] font-semibold text-amber-300 shrink-0">
                                      Archiviato
                                    </span>
                                  )}
                                </div>
                                <span className="text-[11px] font-semibold text-amber-400 shrink-0">
                                  Non compatibile % 1RM
                                </span>
                              </div>
                              <p className="text-[11px] text-zinc-400 leading-relaxed">
                                Esercizio legacy privo di carico esterno ponderabile idoneo al calcolo % 1RM. I record storici rimangono conservati.
                              </p>
                            </div>
                          );
                        }

                        return (
                          <div
                            key={lift.variantId}
                            className="bg-zinc-900/90 border border-zinc-800 rounded-2xl p-3.5 space-y-3"
                          >
                            <div className="min-w-0">
                              <div className="flex items-baseline justify-between gap-2">
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <span className="text-sm font-semibold text-white truncate">
                                    {lift.variantName}
                                  </span>
                                  {isArchivedLift && (
                                    <span className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-[10px] font-semibold text-amber-300 shrink-0">
                                      Archiviato
                                    </span>
                                  )}
                                </div>
                                <span className="text-xs font-medium text-emerald-400 tabular-nums shrink-0">
                                  {deltaGoal >= 0 ? `+${deltaGoal} ${unitLabel}` : `${deltaGoal} ${unitLabel}`}
                                </span>
                              </div>
                            </div>

                            <div className="grid grid-cols-2 gap-2.5">
                              <div>
                                <label className="text-[11px] text-zinc-500 block mb-1">
                                  1RM base ({unitLabel})
                                </label>
                                <EditableNumberInput
                                  value={lift.current1RM}
                                  min={1}
                                  max={500}
                                  allowDecimal
                                  onChange={val =>
                                    updateProgressionPlan(prev => ({
                                      ...prev,
                                      lifts: prev.lifts.map(l =>
                                        l.variantId === lift.variantId
                                          ? {
                                              ...l,
                                              current1RM: val,
                                              target1RM: l.target1RM < val ? val : l.target1RM
                                            }
                                          : l
                                      )
                                    }))
                                  }
                                  className="w-full h-10 bg-zinc-950 border border-zinc-800 focus:border-emerald-500 rounded-xl px-3 text-sm font-mono font-semibold text-white focus:outline-none"
                                />
                              </div>

                              <div>
                                <label className="text-[11px] text-zinc-500 block mb-1">
                                  Obiettivo finale ({unitLabel})
                                </label>
                                <EditableNumberInput
                                  value={lift.target1RM}
                                  min={1}
                                  max={500}
                                  allowDecimal
                                  onChange={val =>
                                    updateProgressionPlan(prev => ({
                                      ...prev,
                                      lifts: prev.lifts.map(l =>
                                        l.variantId === lift.variantId
                                          ? { ...l, target1RM: val }
                                          : l
                                      )
                                    }))
                                  }
                                  className="w-full h-10 bg-zinc-950 border border-emerald-500/40 focus:border-emerald-400 rounded-xl px-3 text-sm font-mono font-semibold text-emerald-400 focus:outline-none"
                                />
                              </div>
                            </div>

                            {/* Precision / Rounding Increment Selector */}
                            <div className="flex items-center justify-between gap-2 pt-1">
                              <span className="text-[11px] text-zinc-500">
                                Scatto carichi
                              </span>
                              <div className="flex items-center gap-1 bg-zinc-950 p-0.5 rounded-lg border border-zinc-800">
                                {[
                                  { id: 'auto', label: `Auto (${activeAutoStep} ${unitLabel})` },
                                  { id: '0.5', label: '0.5' },
                                  { id: '1', label: '1' },
                                  { id: '2.5', label: '2.5' }
                                ].map(opt => {
                                  const isSelected =
                                    opt.id === 'auto'
                                      ? activeRoundingMode === 'auto'
                                      : activeRoundingMode === 'manual' &&
                                        lift.stepKg === Number(opt.id);
                                  return (
                                    <button
                                      key={opt.id}
                                      type="button"
                                      onClick={() =>
                                        updateProgressionPlan(prev => ({
                                          ...prev,
                                          lifts: prev.lifts.map(l =>
                                            l.variantId === lift.variantId
                                              ? opt.id === 'auto'
                                                ? { ...l, roundingMode: 'auto' }
                                                : {
                                                    ...l,
                                                    roundingMode: 'manual',
                                                    stepKg: Number(opt.id)
                                                  }
                                              : l
                                          )
                                        }))
                                      }
                                      className={`px-2 py-1 rounded-md text-[10px] font-semibold transition-colors tabular-nums ${
                                        isSelected
                                          ? 'bg-emerald-500 text-zinc-950'
                                          : 'text-zinc-400 hover:text-zinc-200'
                                      }`}
                                    >
                                      {opt.label}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>

                            {lift.latestEstimated1RM && lift.latestEstimated1RM > 0 && (
                              <div className="text-[11px] text-zinc-400 tabular-nums pt-1 border-t border-zinc-800/70">
                                Miglior 1RM stimato nel ciclo:{' '}
                                <span className="text-zinc-100 font-semibold">
                                  {lift.latestEstimated1RM} {unitLabel}
                                </span>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Frequency & Duration adjustment */}
                  <div className="bg-zinc-900/80 border border-zinc-800 rounded-2xl p-3.5 space-y-3">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <div className="text-xs font-semibold text-zinc-200">
                          Durata ciclo (settimane)
                        </div>
                        <div className="text-[11px] text-zinc-500">
                          Si ferma alla settimana {activeProgression.totalWeeks} su{' '}
                          {activeProgram.totalWeeks}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 bg-zinc-950 p-1 rounded-xl border border-zinc-800">
                        <button
                          type="button"
                          onClick={() => handleUpdateOverviewDuration(activeProgression.totalWeeks - 1)}
                          disabled={activeProgression.totalWeeks <= 2}
                          className="w-9 h-8 rounded-lg text-zinc-300 hover:text-white hover:bg-zinc-800 disabled:opacity-35 flex items-center justify-center transition-colors"
                          aria-label="Riduci settimane"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <EditableNumberInput
                          value={activeProgression.totalWeeks}
                          min={2}
                          max={activeProgram.totalWeeks}
                          onChange={handleUpdateOverviewDuration}
                          ariaLabel="Durata ciclo in settimane"
                          className="w-10 h-8 bg-transparent text-center text-xs font-mono font-bold text-emerald-400 tabular-nums focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => handleUpdateOverviewDuration(activeProgression.totalWeeks + 1)}
                          disabled={activeProgression.totalWeeks >= activeProgram.totalWeeks}
                          className="w-9 h-8 rounded-lg text-zinc-300 hover:text-white hover:bg-zinc-800 disabled:opacity-35 flex items-center justify-center transition-colors"
                          aria-label="Aumenta settimane"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="pt-2.5 border-t border-zinc-800/80 flex items-center justify-between gap-3">
                      <div>
                        <div className="text-xs font-semibold text-zinc-200">
                          Frequenza settimanale
                        </div>
                        <div className="text-[11px] text-zinc-500">
                          Sedute guidate per settimana
                        </div>
                      </div>
                      <div className="flex items-center gap-1 bg-zinc-950 p-1 rounded-xl border border-zinc-800">
                        {[1, 2, 3].map(d => (
                          <button
                            key={d}
                            type="button"
                            onClick={() =>
                              updateProgressionPlan(prev => ({
                                ...prev,
                                daysPerWeek: d,
                                currentDayInWeek: Math.min(prev.currentDayInWeek, d)
                              }))
                            }
                            className={`w-9 h-8 rounded-lg text-xs font-semibold transition-colors ${
                              activeProgression.daysPerWeek === d
                                ? 'bg-emerald-500 text-zinc-950'
                                : 'text-zinc-400 hover:text-white'
                            }`}
                          >
                            {d}x
                          </button>
                        ))}
                      </div>
                    </div>

                    {activeProgression.approachId === 'tidow_distribuito' && (
                      <div className="pt-2.5 border-t border-zinc-800/80 flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-zinc-200">
                            Distribuzione settimanale
                          </div>
                          <div className="text-[11px] text-zinc-500">
                            Sola lettura · per cambiarla riavvia un nuovo ciclo
                          </div>
                        </div>
                        <span className="px-2.5 py-1 rounded-lg bg-zinc-950 border border-zinc-800 text-[11px] font-medium text-emerald-400 shrink-0 text-right">
                          {activeProgression.weeklyDistribution
                            ? formatTidowWeeklyDistributionLabel(activeProgression.weeklyDistribution)
                            : 'Classica (legacy)'}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Restart with new loads & Stop Progression Zone */}
                  <div className="pt-1 space-y-2">
                    {activeProgression.status !== 'completed' && (
                      <button
                        type="button"
                        onClick={switchOverviewToRestart}
                        className="w-full py-2.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-emerald-400 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Ricomincia ciclo da capo con nuovi carichi
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setConfirmStop(true)}
                      className="w-full min-h-[44px] py-2.5 rounded-xl bg-red-500/10 hover:bg-red-500/15 border border-red-500/20 text-red-400 text-xs font-medium flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Interrompi progressione attiva
                    </button>
                  </div>
                </>
              ) : (
                /* TAB: FULL WEEK-BY-WEEK ROADMAP */
                <div className="space-y-3">
                  {/* Lift Selector for concrete kg preview */}
                  {activeProgression.lifts.length > 1 && (
                    <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
                      {activeProgression.lifts.map((l, idx) => (
                        <button
                          key={l.variantId}
                          type="button"
                          onClick={() => setPreviewLiftIdx(idx)}
                          className={`px-3 py-1.5 rounded-xl text-xs font-medium whitespace-nowrap transition-colors ${
                            previewLiftIdx === idx
                              ? 'bg-emerald-500 text-zinc-950 font-semibold'
                              : 'bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-zinc-200'
                          }`}
                        >
                          {l.variantName}
                        </button>
                      ))}
                    </div>
                  )}

                  {activeProgram.weeks.slice(0, activeProgression.totalWeeks).map(week => {
                    const liftForPreview =
                      activeProgression.lifts[previewLiftIdx] || activeProgression.lifts[0];
                    const previewSem = liftForPreview
                      ? getLiftSemantics(liftForPreview.variantId, liftForPreview.variantName)
                      : null;
                    const previewUnit = previewSem?.displayExternalUnit || 'kg';
                    const isPreviewEligible = Boolean(previewSem?.isProgressionEligible);
                    const isCurrentWeek =
                      activeProgression.status === 'active' &&
                      week.weekNumber === activeProgression.currentWeek;
                    const isLastConfiguredWeek = week.weekNumber === activeProgression.totalWeeks;
                    const visibleDays = Array.from(
                      { length: activeProgression.daysPerWeek },
                      (_, i) =>
                        resolveEffectiveDayPrescription(
                          activeProgram,
                          week,
                          i + 1,
                          activeProgression.daysPerWeek,
                          activeProgression.weeklyDistribution
                        )
                    );
                    const weekRefMax =
                      liftForPreview && isPreviewEligible
                        ? Math.round(
                            computeWorkingReferenceMax(
                              liftForPreview,
                              week.weekNumber,
                              activeProgression.totalWeeks
                            ) * 10
                          ) / 10
                        : 0;

                    return (
                      <div
                        key={week.weekNumber}
                        className={`rounded-2xl border overflow-hidden ${
                          isCurrentWeek
                            ? 'bg-zinc-900 border-emerald-500/45'
                            : 'bg-zinc-900/70 border-zinc-800/80'
                        }`}
                      >
                        <div className="px-3.5 py-2.5 border-b border-zinc-800/70 flex items-baseline justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-semibold text-white">
                                {week.title}
                              </span>
                              <span className="text-[11px] text-emerald-400 font-medium">
                                · {week.methodTag}
                              </span>
                            </div>
                            <div className="text-[11px] text-zinc-500">{week.phase}</div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            {weekRefMax > 0 && (
                              <span className="text-[10px] font-mono text-zinc-400 tabular-nums">
                                Rif. {weekRefMax} {previewUnit}
                              </span>
                            )}
                            {isCurrentWeek ? (
                              <span className="text-[10px] font-semibold text-emerald-400">
                                In corso
                              </span>
                            ) : isLastConfiguredWeek ? (
                              <span className="text-[10px] font-semibold text-zinc-400">
                                Fine ciclo
                              </span>
                            ) : null}
                          </div>
                        </div>

                        <div className="divide-y divide-zinc-800/60">
                          {visibleDays.map(day => {
                            const doneEntry = activeProgression.completedSessions.find(
                              c =>
                                c.weekNumber === week.weekNumber && c.dayInWeek === day.dayNumber
                            );
                            const isNextSlot =
                              activeProgression.status === 'active' &&
                              week.weekNumber === activeProgression.currentWeek &&
                              day.dayNumber === activeProgression.currentDayInWeek;

                            return (
                              <div
                                key={day.dayNumber}
                                className="px-3.5 py-2.5 flex items-center justify-between gap-3"
                              >
                                <div className="min-w-0 flex-1 space-y-0.5">
                                  <div className="flex items-center gap-1.5 text-xs">
                                    {doneEntry ? (
                                      <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0 stroke-[3]" />
                                    ) : (
                                      <Calendar className="w-3 h-3 text-zinc-500 shrink-0" />
                                    )}
                                    <span className="font-medium text-zinc-200 truncate">
                                      {activeProgression.approachId === 'tidow_distribuito' &&
                                      activeProgression.weeklyDistribution
                                        ? day.label
                                        : `G${day.dayNumber} · ${day.label}`}
                                    </span>
                                    {doneEntry && (
                                      <span className="text-[10px] text-emerald-400 tabular-nums shrink-0">
                                        ({doneEntry.adherencePct}%)
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-[11px] font-mono text-zinc-400 tabular-nums">
                                    {formatBlocksCompact(day.blocks)}
                                  </div>
                                  {liftForPreview &&
                                    (isPreviewEligible ? (
                                      <div className="text-[11px] font-mono text-emerald-400/90 tabular-nums">
                                        {formatBlocksWithKg(
                                          day.blocks,
                                          liftForPreview,
                                          week.weekNumber,
                                          activeProgression.totalWeeks,
                                          previewUnit
                                        )}
                                      </div>
                                    ) : (
                                      <div className="text-[11px] text-amber-400/90">
                                        Percentuali % 1RM non applicabili a questo esercizio legacy
                                      </div>
                                    ))}
                                </div>

                                <button
                                  type="button"
                                  onClick={() => {
                                    startProgressionSession(week.weekNumber, day.dayNumber);
                                    onClose();
                                    onStartSession?.();
                                  }}
                                  className={`px-3 py-1.5 rounded-xl text-[11px] font-semibold shrink-0 flex items-center gap-1 transition-colors ${
                                    isNextSlot
                                      ? 'bg-emerald-500 hover:bg-emerald-400 text-zinc-950'
                                      : 'bg-zinc-800 hover:bg-zinc-700 text-zinc-200'
                                  }`}
                                >
                                  {doneEntry ? (
                                    <>
                                      <RotateCcw className="w-3 h-3" />
                                      <span>Ripeti</span>
                                    </>
                                  ) : (
                                    <>
                                      <Play className="w-3 h-3 fill-current" />
                                      <span>Avvia</span>
                                    </>
                                  )}
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Overview Footer CTA */}
            <div className="px-4 py-3 border-t border-zinc-800 bg-zinc-900/95 shrink-0">
              {activeProgression.status === 'completed' ? (
                <button
                  type="button"
                  onClick={switchOverviewToRestart}
                  className="w-full py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-bold text-xs uppercase tracking-wider flex items-center justify-center gap-2 transition-colors"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>Ricomincia Progressione con Nuovi Carichi</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    startProgressionSession();
                    onClose();
                    onStartSession?.();
                  }}
                  className="w-full py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-bold text-xs uppercase tracking-wider flex items-center justify-center gap-2 transition-colors"
                >
                  <Play className="w-4 h-4 fill-current" />
                  <span>
                    Avvia Settimana {activeProgression.currentWeek} · Giorno{' '}
                    {activeProgression.currentDayInWeek}
                  </span>
                </button>
              )}
            </div>
          </>
        ) : (
          /* ================================================================ */
          /* MODE B: SETUP NEW PROGRESSION                                    */
          /* ================================================================ */
          <>
            <div className="flex-1 overflow-y-auto px-4 py-4 space-y-5">
              {/* Step 1: Approach Selector */}
              <section className="space-y-2.5">
                <h3 className="text-xs font-semibold text-zinc-400">
                  1. Scegli l'approccio di progressione
                </h3>

                <div className="space-y-2">
                  {PROGRESSION_PROGRAMS.map(prog => {
                    const isSelected = prog.id === selectedApproachId;
                    return (
                      <div
                        key={prog.id}
                        className={`rounded-2xl border transition-colors overflow-hidden ${
                          isSelected
                            ? 'bg-zinc-900 border-emerald-500/60'
                            : 'bg-zinc-900/50 border-zinc-800/80 hover:border-zinc-700'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            if (prog.id === 'tidow_distribuito' && selectedApproachId !== 'tidow_distribuito') {
                              setWeeklyDistribution('uniform');
                            }
                            setSelectedApproachId(prog.id);
                            setDaysPerWeek(prog.defaultDaysPerWeek);
                            setDurationWeeks(prog.totalWeeks);
                          }}
                          className="w-full text-left p-3.5 space-y-1.5"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-sm font-semibold text-white">
                                  {prog.name}
                                </span>
                                {prog.recommended && (
                                  <span className="text-[10px] font-semibold text-emerald-400">
                                    · Proposto
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-zinc-500 mt-0.5">
                                {prog.authorTag}
                              </div>
                            </div>

                            <div
                              className={`w-5 h-5 rounded-full flex items-center justify-center border shrink-0 mt-0.5 ${
                                isSelected
                                  ? 'bg-emerald-500 border-emerald-500 text-zinc-950'
                                  : 'border-zinc-700'
                              }`}
                            >
                              {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                            </div>
                          </div>

                          <p className="text-xs text-zinc-400 leading-relaxed">{prog.summary}</p>
                        </button>

                        {/* Expandable Preview of Weeks for selected approach */}
                        {isSelected && (
                          <div className="border-t border-zinc-800/80 px-3.5 py-2.5 bg-zinc-950/60">
                            <button
                              type="button"
                              onClick={() => setShowProgramPreview(prev => !prev)}
                              className="w-full flex items-center justify-between text-[11px] font-medium text-emerald-400"
                            >
                              <span>
                                Vedi schema percentuali (Settimane 1–{effectiveDurationWeeks})
                              </span>
                              <ChevronDown
                                className={`w-3.5 h-3.5 transition-transform ${
                                  showProgramPreview ? 'rotate-180' : ''
                                }`}
                              />
                            </button>

                            {showProgramPreview && (
                              <div className="mt-2.5 space-y-1.5 pt-2 border-t border-zinc-800/70">
                                {prog.weeks.slice(0, effectiveDurationWeeks).map(w => {
                                  const previewDay1 = resolveEffectiveDayPrescription(
                                    prog,
                                    w,
                                    1,
                                    daysPerWeek,
                                    prog.id === 'tidow_distribuito' ? weeklyDistribution : undefined
                                  );
                                  const showLightenedG3 =
                                    prog.id === 'tidow_distribuito' &&
                                    weeklyDistribution === 'two_same_third_light' &&
                                    daysPerWeek === 3;
                                  const previewDay3 = showLightenedG3
                                    ? resolveEffectiveDayPrescription(
                                        prog,
                                        w,
                                        3,
                                        daysPerWeek,
                                        weeklyDistribution
                                      )
                                    : null;

                                  return (
                                    <div key={w.weekNumber} className="space-y-0.5 text-[11px]">
                                      <div className="flex items-baseline justify-between gap-2">
                                        <span className="text-zinc-400 shrink-0">
                                          Sett. {w.weekNumber} ({w.methodTag})
                                        </span>
                                        <span className="font-mono text-zinc-200 text-right tabular-nums">
                                          {formatBlocksCompact(previewDay1.blocks)}
                                        </span>
                                      </div>
                                      {previewDay3 && (
                                        <div className="flex items-baseline justify-between gap-2 text-[10px]">
                                          <span className="text-amber-300/90 shrink-0">
                                            {previewDay3.label} (-{TIDOW_THIRD_DAY_LIGHTEN_PERCENT_POINTS} pp)
                                          </span>
                                          <span className="font-mono text-amber-200/90 text-right tabular-nums">
                                            {formatBlocksCompact(previewDay3.blocks)}
                                          </span>
                                        </div>
                                      )}
                                    </div>
                                  );
                                })}
                                {effectiveDurationWeeks < prog.totalWeeks && (
                                  <p className="text-[10px] text-zinc-500 pt-1">
                                    Si interrompe alla settimana {effectiveDurationWeeks} su {prog.totalWeeks}.
                                  </p>
                                )}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* Step 2: Cycle Duration (Stopping Week) */}
              <section className="space-y-2">
                <div className="flex items-baseline justify-between gap-2">
                  <h3 className="text-xs font-semibold text-zinc-400">
                    2. Durata del ciclo (settimana di stop)
                  </h3>
                  <span className="text-[11px] font-mono text-emerald-400 tabular-nums shrink-0">
                    {effectiveDurationWeeks} / {selectedProgram.totalWeeks} sett.
                  </span>
                </div>

                <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-zinc-300 leading-snug">
                      Si interrompe alla{' '}
                      <strong className="text-white tabular-nums">
                        Settimana {effectiveDurationWeeks}
                      </strong>{' '}
                      per ricominciare con altri carichi
                    </span>

                    <div className="flex items-center gap-1 bg-zinc-950 p-1 rounded-xl border border-zinc-800 shrink-0">
                      <button
                        type="button"
                        onClick={() => setDurationWeeks(w => Math.max(2, w - 1))}
                        disabled={effectiveDurationWeeks <= 2}
                        className="w-8 h-8 rounded-lg bg-zinc-900 hover:bg-zinc-800 disabled:opacity-35 text-zinc-200 flex items-center justify-center transition-colors"
                        aria-label="Diminuisci durata settimane"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <EditableNumberInput
                        value={effectiveDurationWeeks}
                        min={2}
                        max={selectedProgram.totalWeeks}
                        onChange={val => setDurationWeeks(val)}
                        ariaLabel="Numero settimane progressione"
                        className="w-9 h-8 bg-transparent text-center text-sm font-mono font-bold text-white tabular-nums focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setDurationWeeks(w => Math.min(selectedProgram.totalWeeks, w + 1))
                        }
                        disabled={effectiveDurationWeeks >= selectedProgram.totalWeeks}
                        className="w-8 h-8 rounded-lg bg-zinc-900 hover:bg-zinc-800 disabled:opacity-35 text-zinc-200 flex items-center justify-center transition-colors"
                        aria-label="Aumenta durata settimane"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {durationPresets.map(w => {
                      const active = effectiveDurationWeeks === w;
                      return (
                        <button
                          key={w}
                          type="button"
                          onClick={() => setDurationWeeks(w)}
                          className={`px-3 py-1.5 rounded-xl text-[11px] font-semibold border transition-colors tabular-nums ${
                            active
                              ? 'bg-emerald-500 text-zinc-950 border-emerald-500'
                              : 'bg-zinc-950 text-zinc-400 border-zinc-800 hover:text-zinc-200 hover:border-zinc-700'
                          }`}
                        >
                          {w === selectedProgram.totalWeeks ? `${w} sett. (Completo)` : `${w} sett.`}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </section>

              {/* Step 3: Weekly Frequency & Tidow Weekly Distribution */}
              <section className="space-y-3">
                <div className="space-y-2">
                  <div className="flex items-baseline justify-between gap-2">
                    <h3 className="text-xs font-semibold text-zinc-400">
                      3. Sedute a settimana
                    </h3>
                    <span className="text-[11px] text-zinc-500 text-right">
                      {selectedApproachId === 'tidow_distribuito'
                        ? daysPerWeek === 1
                          ? 'Seduta 1'
                          : daysPerWeek === 2
                          ? 'Seduta 1 e Seduta 2 identiche'
                          : weeklyDistribution === 'two_same_third_light'
                          ? 'Seduta 1, 2 uguali · Seduta 3 alleggerita'
                          : 'Seduta 1, 2 e 3 identiche'
                        : daysPerWeek === 1
                        ? 'Solo seduta principale'
                        : daysPerWeek === 2
                        ? 'Principale + Richiamo tecnico'
                        : 'Principale + Tecnico + Dinamico'}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {(selectedApproachId === 'tidow_distribuito'
                      ? [
                          { n: 1, sub: 'Seduta 1' },
                          { n: 2, sub: '2 identiche' },
                          {
                            n: 3,
                            sub:
                              weeklyDistribution === 'two_same_third_light'
                                ? '2 + 3ª -5 pp'
                                : '3 identiche'
                          }
                        ]
                      : [
                          { n: 1, sub: 'Principale' },
                          { n: 2, sub: '+ Tecnico' },
                          { n: 3, sub: '+ Dinamico' }
                        ]
                    ).map(item => (
                      <button
                        key={item.n}
                        type="button"
                        onClick={() => setDaysPerWeek(item.n)}
                        className={`py-2.5 px-2 rounded-xl border text-center transition-colors ${
                          daysPerWeek === item.n
                            ? 'bg-emerald-500/15 border-emerald-500 text-white'
                            : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        <div className="text-sm font-semibold tabular-nums">{item.n}× / sett</div>
                        <div className="text-[10px] text-zinc-400">{item.sub}</div>
                      </button>
                    ))}
                  </div>
                </div>

                {selectedApproachId === 'tidow_distribuito' && (
                  <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-3 space-y-2.5">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-xs font-semibold text-zinc-200">
                        Distribuzione settimanale
                      </span>
                      {isRestartMode && activeProgression?.approachId === 'tidow_distribuito' && (
                        <span className="text-[10px] text-zinc-500 shrink-0">
                          {activeProgression.weeklyDistribution
                            ? 'Precompilata dal ciclo prec.'
                            : 'Legacy → nuovo ciclo: identiche'}
                        </span>
                      )}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {[
                        {
                          id: 'uniform' as TidowWeeklyDistribution,
                          title: 'Sedute identiche',
                          desc: 'Tutte le sedute mantengono serie, ripetizioni, percentuali e recuperi identici.'
                        },
                        {
                          id: 'two_same_third_light' as TidowWeeklyDistribution,
                          title: 'Due uguali + terza alleggerita',
                          desc:
                            daysPerWeek === 3
                              ? `Seduta 1 e Seduta 2 identiche; Seduta 3 — Alleggerita riduce ogni carico di ${TIDOW_THIRD_DAY_LIGHTEN_PERCENT_POINTS} punti %.`
                              : `Con ${daysPerWeek === 1 ? '1 seduta' : '2 sedute'} restano identiche; lo scarico di ${TIDOW_THIRD_DAY_LIGHTEN_PERCENT_POINTS} pp si applica solo con 3 sedute.`
                        }
                      ].map(opt => {
                        const active = weeklyDistribution === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            aria-pressed={active}
                            onClick={() => setWeeklyDistribution(opt.id)}
                            className={`text-left p-2.5 rounded-xl border transition-colors space-y-1 ${
                              active
                                ? 'bg-emerald-500/15 border-emerald-500 text-white'
                                : 'bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-semibold">{opt.title}</span>
                              <span
                                className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                                  active
                                    ? 'bg-emerald-500 border-emerald-500 text-zinc-950'
                                    : 'border-zinc-700'
                                }`}
                              >
                                {active && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                              </span>
                            </div>
                            <p className="text-[10px] text-zinc-400 leading-snug">{opt.desc}</p>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </section>

              {/* Step 4: Select Lifts of Interest */}
              <section className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-zinc-400">
                    4. Seleziona le alzate ({selectedLifts.length})
                  </h3>
                  <button
                    type="button"
                    onClick={() => setShowExercisePicker(prev => !prev)}
                    className="text-xs font-medium text-emerald-400 hover:text-emerald-300 flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Altro esercizio
                  </button>
                </div>

                {/* Quick Lift Selection Chips */}
                <div className="flex flex-wrap gap-1.5">
                  {popularVariants.map(v => {
                    const active = selectedLifts.some(l => l.variantId === v.id);
                    return (
                      <button
                        key={v.id}
                        type="button"
                        onClick={() => toggleLiftInSetup(v.id)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors flex items-center gap-1.5 ${
                          active
                            ? 'bg-emerald-500 text-zinc-950 border-emerald-500 font-semibold'
                            : 'bg-zinc-900 text-zinc-300 border-zinc-800 hover:border-zinc-700'
                        }`}
                      >
                        {active && <Check className="w-3 h-3 stroke-[3]" />}
                        <span>{v.name}</span>
                      </button>
                    );
                  })}
                </div>

                {/* Searchable Full Catalog Picker */}
                {showExercisePicker && (
                  <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-3 space-y-2">
                    <div className="flex items-center gap-1.5">
                      {[
                        { id: 'all', label: 'Tutti' },
                        { id: 'fondamentale', label: 'Fondamentali' }
                      ].map(tab => (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() =>
                            setPickerFilter(tab.id as 'all' | 'fondamentale')
                          }
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                            pickerFilter === tab.id
                              ? 'bg-emerald-500 text-zinc-950'
                              : 'bg-zinc-950 border border-zinc-800 text-zinc-400 hover:text-zinc-200'
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={e => setSearchQuery(e.target.value)}
                        placeholder="Cerca esercizio con carico esterno (es. stacco, front squat, manubri...)"
                        className="w-full h-9 pl-8 pr-3 rounded-xl bg-zinc-950 border border-zinc-800 text-xs text-white placeholder:text-zinc-600 focus:outline-none focus:border-emerald-500"
                      />
                    </div>
                    <div className="max-h-40 overflow-y-auto divide-y divide-zinc-800/60">
                      {filteredSearchVariants.map(v => {
                        const active = selectedLifts.some(l => l.variantId === v.id);
                        const vSem = classifyExerciseSemantics(v);
                        return (
                          <button
                            key={v.id}
                            type="button"
                            onClick={() => toggleLiftInSetup(v.id)}
                            className="w-full py-2 px-1.5 flex items-center justify-between text-left text-xs hover:bg-zinc-800/50 rounded-lg"
                          >
                            <span className={active ? 'text-emerald-400 font-semibold' : 'text-zinc-200'}>
                              {v.name}
                            </span>
                            <span className="text-[10px] text-zinc-500">
                              {active ? 'Selezionato' : `${vSem.displayExternalUnit} · ${v.muscleGroup.replace('_', ' ')}`}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </section>

              {/* Step 5: Quantitative Goals per Selected Lift */}
              <section className="space-y-2.5">
                <h3 className="text-xs font-semibold text-zinc-400">
                  5. Fissa gli obiettivi quantitativi (1RM → Obiettivo)
                </h3>

                {selectedLifts.length === 0 ? (
                  <div className="bg-zinc-900/60 border border-dashed border-zinc-800 rounded-2xl p-5 text-center text-xs text-zinc-500">
                    Seleziona almeno un'alzata qui sopra per impostare i carichi obiettivo.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {selectedLifts.map(lift => {
                      const activeWeeks = selectedProgram.weeks.slice(0, effectiveDurationWeeks);
                      const week1 = activeWeeks[0];
                      const weekMidIdx = Math.floor((activeWeeks.length - 1) / 2);
                      const weekMid =
                        activeWeeks.length > 2 && weekMidIdx > 0 && weekMidIdx < activeWeeks.length - 1
                          ? activeWeeks[weekMidIdx]
                          : null;
                      const weekLast = activeWeeks[activeWeeks.length - 1];
                      const prevCycleLift = isRestartMode
                        ? activeProgression?.lifts.find(pl => pl.variantId === lift.variantId)
                        : undefined;
                      const liftSem = getLiftSemantics(lift.variantId, lift.variantName);
                      const unitLabel = liftSem.displayExternalUnit;
                      const deltaKg = Math.round((lift.target1RM - lift.current1RM) * 10) / 10;
                      const setupRoundingMode = lift.roundingMode || 'auto';
                      const autoStep = getEffectiveRoundingStep(
                        Math.max(lift.current1RM, lift.target1RM),
                        lift.stepKg,
                        'auto'
                      );

                      return (
                        <div
                          key={lift.variantId}
                          className="bg-zinc-900 border border-zinc-800 rounded-2xl p-3.5 space-y-3"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 min-w-0">
                                <Target className="w-4 h-4 text-emerald-400 shrink-0" />
                                <span className="text-sm font-semibold text-white truncate">
                                  {lift.variantName}
                                </span>
                              </div>
                              {prevCycleLift && (
                                <p className="text-[10px] text-zinc-500 font-mono tabular-nums mt-0.5 pl-6">
                                  Ciclo prec.: {prevCycleLift.current1RM} → {prevCycleLift.target1RM} {unitLabel}
                                  {prevCycleLift.latestEstimated1RM
                                    ? ` · Stimato ${prevCycleLift.latestEstimated1RM} ${unitLabel}`
                                    : ''}
                                </p>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => toggleLiftInSetup(lift.variantId)}
                              className="p-1.5 rounded-lg text-zinc-500 hover:text-red-400 hover:bg-red-500/10 transition-colors"
                              aria-label={`Rimuovi ${lift.variantName}`}
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          <div className="grid grid-cols-2 gap-2.5">
                            <div>
                              <label className="text-[11px] text-zinc-500 block mb-1">
                                1RM attuale stimato ({unitLabel})
                              </label>
                              <EditableNumberInput
                                value={lift.current1RM}
                                min={1}
                                max={500}
                                allowDecimal
                                onChange={val => {
                                  const stepForTarget = getEffectiveRoundingStep(
                                    val,
                                    lift.stepKg,
                                    setupRoundingMode
                                  );
                                  updateSetupLift(lift.variantId, {
                                    current1RM: val,
                                    target1RM:
                                      lift.target1RM < val
                                        ? roundToGymIncrement(val * 1.05, stepForTarget)
                                        : lift.target1RM
                                  });
                                }}
                                className="w-full h-10 bg-zinc-950 border border-zinc-800 focus:border-emerald-500 rounded-xl px-3 text-sm font-mono font-semibold text-white focus:outline-none"
                              />
                            </div>

                            <div>
                              <label className="text-[11px] text-zinc-500 block mb-1">
                                Obiettivo target ({unitLabel})
                              </label>
                              <EditableNumberInput
                                value={lift.target1RM}
                                min={1}
                                max={500}
                                allowDecimal
                                onChange={val =>
                                  updateSetupLift(lift.variantId, { target1RM: val })
                                }
                                className="w-full h-10 bg-zinc-950 border border-emerald-500/40 focus:border-emerald-400 rounded-xl px-3 text-sm font-mono font-semibold text-emerald-400 focus:outline-none"
                              />
                            </div>
                          </div>

                          {/* Quick Goal Boost Presets */}
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5">
                              {[
                                { label: '+5%', factor: 1.05 },
                                { label: '+10%', factor: 1.1 },
                                { label: '+15%', factor: 1.15 }
                              ].map(p => (
                                <button
                                  key={p.label}
                                  type="button"
                                  onClick={() => {
                                    const stepForTarget = getEffectiveRoundingStep(
                                      lift.current1RM,
                                      lift.stepKg,
                                      setupRoundingMode
                                    );
                                    updateSetupLift(lift.variantId, {
                                      target1RM: roundToGymIncrement(
                                        lift.current1RM * p.factor,
                                        stepForTarget
                                      )
                                    });
                                  }}
                                  className="px-2 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-[10px] font-medium text-zinc-300 transition-colors"
                                >
                                  {p.label}
                                </button>
                              ))}
                            </div>
                            <span className="text-[11px] font-mono text-emerald-400 tabular-nums">
                              {deltaKg >= 0 ? `+${deltaKg} ${unitLabel}` : `${deltaKg} ${unitLabel}`}
                            </span>
                          </div>

                          {/* Precision / Rounding Increment Selector */}
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] text-zinc-500">Scatto carichi</span>
                            <div className="flex items-center gap-1 bg-zinc-950 p-0.5 rounded-lg border border-zinc-800">
                              {[
                                { id: 'auto', label: `Auto (${autoStep} ${unitLabel})` },
                                { id: '0.5', label: '0.5' },
                                { id: '1', label: '1' },
                                { id: '2.5', label: '2.5' }
                              ].map(opt => {
                                const isSelected =
                                  opt.id === 'auto'
                                    ? setupRoundingMode === 'auto'
                                    : setupRoundingMode === 'manual' &&
                                      lift.stepKg === Number(opt.id);
                                return (
                                  <button
                                    key={opt.id}
                                    type="button"
                                    onClick={() =>
                                      updateSetupLift(
                                        lift.variantId,
                                        opt.id === 'auto'
                                          ? { roundingMode: 'auto' }
                                          : { roundingMode: 'manual', stepKg: Number(opt.id) }
                                      )
                                    }
                                    className={`px-2 py-1 rounded-md text-[10px] font-semibold transition-colors tabular-nums ${
                                      isSelected
                                        ? 'bg-emerald-500 text-zinc-950'
                                        : 'text-zinc-400 hover:text-zinc-200'
                                    }`}
                                  >
                                    {opt.label}
                                  </button>
                                );
                              })}
                            </div>
                          </div>

                          {/* Concrete Calculated Kg Preview */}
                          <div className="pt-2 border-t border-zinc-800/80 space-y-1.5 text-[11px] font-mono tabular-nums">
                            {[
                              { week: week1, label: `Sett. 1 (${selectedApproachId === 'tidow_distribuito' ? 'Seduta 1' : 'G1'}):`, cls: 'text-zinc-300' },
                              ...(weekMid
                                ? [
                                    {
                                      week: weekMid,
                                      label: `Sett. ${weekMid.weekNumber} (${selectedApproachId === 'tidow_distribuito' ? 'Seduta 1' : 'G1'}):`,
                                      cls: 'text-zinc-200'
                                    }
                                  ]
                                : []),
                              { week: weekLast, label: `Sett. ${weekLast.weekNumber} (Fine ciclo):`, cls: 'text-emerald-400/90' }
                            ].map(item => {
                              const effectiveDist =
                                selectedApproachId === 'tidow_distribuito'
                                  ? weeklyDistribution
                                  : undefined;
                              const day1 = resolveEffectiveDayPrescription(
                                selectedProgram,
                                item.week,
                                1,
                                daysPerWeek,
                                effectiveDist
                              );
                              const day3 =
                                selectedApproachId === 'tidow_distribuito' &&
                                weeklyDistribution === 'two_same_third_light' &&
                                daysPerWeek === 3
                                  ? resolveEffectiveDayPrescription(
                                      selectedProgram,
                                      item.week,
                                      3,
                                      daysPerWeek,
                                      effectiveDist
                                    )
                                  : null;
                              return (
                                <div key={item.week.weekNumber} className="space-y-0.5">
                                  <div className="flex items-baseline justify-between gap-2">
                                    <span className="text-zinc-500 font-sans shrink-0">
                                      {item.label}
                                    </span>
                                    <span className={`${item.cls} text-right`}>
                                      {formatBlocksWithKg(
                                        day1.blocks,
                                        lift,
                                        item.week.weekNumber,
                                        effectiveDurationWeeks,
                                        unitLabel
                                      )}
                                    </span>
                                  </div>
                                  {day3 && (
                                    <div className="flex items-baseline justify-between gap-2 text-[10px]">
                                      <span className="text-amber-300/90 font-sans shrink-0">
                                        {day3.label}:
                                      </span>
                                      <span className="text-amber-200/90 text-right">
                                        {formatBlocksWithKg(
                                          day3.blocks,
                                          lift,
                                          item.week.weekNumber,
                                          effectiveDurationWeeks,
                                          unitLabel
                                        )}
                                      </span>
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            </div>

            {/* Setup / Restart Footer CTAs */}
            <div className="px-4 py-3 border-t border-zinc-800 bg-zinc-900/95 grid grid-cols-2 gap-2.5 shrink-0">
              <button
                type="button"
                disabled={selectedLifts.length === 0}
                onClick={() => handleCreatePlan(false)}
                className="h-11 rounded-xl bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-zinc-200 font-semibold text-xs transition-colors"
              >
                {isRestartMode ? 'Salva Nuovo Ciclo' : 'Salva Piano'}
              </button>
              <button
                type="button"
                disabled={selectedLifts.length === 0}
                onClick={() => handleCreatePlan(true)}
                className="h-11 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-zinc-950 font-bold text-xs flex items-center justify-center gap-1.5 transition-colors"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>{isRestartMode ? 'Ricomincia & Avvia S1' : 'Inizia & Avvia'}</span>
              </button>
            </div>
          </>
        )}
      </ModalShell>
    </>
  );
};
