import React, { useState, useMemo, useEffect } from 'react';
import { useWorkout } from '../context/WorkoutContext';
import {
  PROGRESSION_PROGRAMS,
  getProgressionProgramById,
  estimate1RM,
  roundToGymIncrement,
  computeWorkingReferenceMax,
  getEffectiveRoundingStep,
  formatBlocksCompact,
  formatBlocksWithKg
} from '../data/progressionPrograms';
import { ProgressionApproachId, ProgressionLiftGoal } from '../types/workout';
import { EditableNumberInput } from './EditableNumberInput';
import {
  X,
  TrendingUp,
  Check,
  Play,
  Target,
  Search,
  Plus,
  Trash2,
  ChevronDown,
  AlertTriangle,
  Calendar,
  Sparkles,
  RotateCcw
} from 'lucide-react';

interface ProgressionModalProps {
  isOpen: boolean;
  mode: 'setup' | 'overview';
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
  'trazioni_sbarra'
];

export const ProgressionModal: React.FC<ProgressionModalProps> = ({
  isOpen,
  mode,
  onClose,
  onStartSession
}) => {
  const {
    variants,
    variantWeights,
    activeProgression,
    startProgressionPlan,
    updateProgressionPlan,
    stopProgressionPlan,
    startProgressionSession,
    getLastRecordedWeightForVariant
  } = useWorkout();

  // Compute smart starting 1RM estimate for any variant using best actual set from history
  const buildLiftGoalFromVariant = (variantId: string): ProgressionLiftGoal | null => {
    const v = variants.find(item => item.id === variantId);
    if (!v) return null;
    const stats = variantWeights[variantId];
    const defaultStepKg = v.suggestedStepKg || (v.equipment === 'bilanciere' ? 2.5 : 2);

    let est1RM = 0;
    if (stats && stats.history && stats.history.length > 0) {
      let bestFromHistory = 0;
      stats.history.forEach(entry => {
        entry.sets.forEach(s => {
          if (s.weight > 0 && s.reps > 0) {
            bestFromHistory = Math.max(bestFromHistory, estimate1RM(s.weight, s.reps));
          }
        });
      });
      est1RM = bestFromHistory;
    }

    if (est1RM <= 0 && stats && stats.maxWeightKg > 0) {
      const refReps = stats.lastUsedReps && stats.lastUsedReps > 0 ? stats.lastUsedReps : 5;
      est1RM = estimate1RM(stats.maxWeightKg, refReps);
    }

    if (est1RM <= 0) {
      const lastW = getLastRecordedWeightForVariant(v.id, v.name);
      est1RM = lastW > 0 ? estimate1RM(lastW, 5) : 60;
    }

    const base1RM = Math.max(10, roundToGymIncrement(est1RM || 60, 0.5));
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

  // --- SETUP MODE STATE ---
  const [selectedApproachId, setSelectedApproachId] =
    useState<ProgressionApproachId>('tidow_distribuito');
  const [daysPerWeek, setDaysPerWeek] = useState<number>(2);
  const [selectedLifts, setSelectedLifts] = useState<ProgressionLiftGoal[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [showExercisePicker, setShowExercisePicker] = useState(false);
  const [showProgramPreview, setShowProgramPreview] = useState(false);

  // --- OVERVIEW MODE STATE ---
  const [overviewTab, setOverviewTab] = useState<'obiettivi' | 'calendario'>('obiettivi');
  const [previewLiftIdx, setPreviewLiftIdx] = useState<number>(0);
  const [confirmStop, setConfirmStop] = useState(false);

  // Re-initialize fresh defaults whenever modal opens in setup mode so PR changes are never stale
  useEffect(() => {
    if (isOpen && mode === 'setup') {
      const defaults = ['back_squat', 'panca_piana']
        .map(id => buildLiftGoalFromVariant(id))
        .filter((x): x is ProgressionLiftGoal => x !== null);
      setSelectedLifts(defaults);
      setSearchQuery('');
      setShowExercisePicker(false);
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
    const byId = POPULAR_LIFT_IDS.map(id => variants.find(v => v.id === id)).filter(Boolean);
    if (byId.length >= 4) return byId as typeof variants;
    return variants.filter(v => v.category === 'fondamentale').slice(0, 8);
  }, [variants]);

  const filteredSearchVariants = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = variants.filter(v => v.category !== 'cardio');
    if (!q) return list.slice(0, 24);
    return list
      .filter(
        v =>
          v.name.toLowerCase().includes(q) ||
          v.muscleGroup.toLowerCase().includes(q) ||
          v.equipment.toLowerCase().includes(q)
      )
      .slice(0, 30);
  }, [variants, searchQuery]);

  if (!isOpen) return null;

  const isOverview = mode === 'overview' && Boolean(activeProgression && activeProgram);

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
      lifts: prev.lifts.map(l => ({
        ...l,
        current1RM: Math.max(5, Math.round((l.current1RM + deltaKg) * 2) / 2),
        target1RM: Math.max(
          Math.max(5, Math.round((l.current1RM + deltaKg) * 2) / 2),
          l.target1RM
        )
      }))
    }));
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className="bg-zinc-950 border-t sm:border border-zinc-800 rounded-t-3xl sm:rounded-3xl w-full max-w-lg max-h-[92vh] flex flex-col shadow-2xl overflow-hidden"
        onClick={e => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="px-4 py-3.5 border-b border-zinc-800/90 bg-zinc-900/90 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/15 text-emerald-400 flex items-center justify-center shrink-0">
              <TrendingUp className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-white truncate">
                {isOverview ? activeProgression!.approachName : 'Configura Progressione'}
              </h2>
              <p className="text-xs text-zinc-400 truncate">
                {isOverview
                  ? `Settimana ${activeProgression!.currentWeek}/${activeProgression!.totalWeeks} · ${activeProgression!.daysPerWeek} sedute/sett.`
                  : 'Fissa i tuoi obiettivi di carico e segui volumi guidati'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-xl bg-zinc-800/80 hover:bg-zinc-800 text-zinc-400 hover:text-white flex items-center justify-center shrink-0 transition-colors"
            aria-label="Chiudi"
          >
            <X className="w-4 h-4" />
          </button>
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
                          Alleggerisci (-2,5 kg)
                        </button>
                        <button
                          type="button"
                          onClick={() => handleAdjustAllReferenceLoads(+2.5)}
                          className="flex-1 py-2 px-2.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-[11px] font-medium text-emerald-300 transition-colors"
                        >
                          Incrementa (+2,5 kg)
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
                        const deltaGoal = Math.round((lift.target1RM - lift.current1RM) * 10) / 10;
                        const activeRoundingMode = lift.roundingMode || 'auto';
                        const activeAutoStep = getEffectiveRoundingStep(
                          Math.max(lift.current1RM, lift.target1RM),
                          lift.stepKg,
                          'auto'
                        );
                        return (
                          <div
                            key={lift.variantId}
                            className="bg-zinc-900/90 border border-zinc-800 rounded-2xl p-3.5 space-y-3"
                          >
                            <div className="flex items-baseline justify-between gap-2">
                              <span className="text-sm font-semibold text-white truncate">
                                {lift.variantName}
                              </span>
                              <span className="text-xs font-medium text-emerald-400 tabular-nums shrink-0">
                                {deltaGoal >= 0 ? `+${deltaGoal} kg` : `${deltaGoal} kg`}
                              </span>
                            </div>

                            <div className="grid grid-cols-2 gap-2.5">
                              <div>
                                <label className="text-[11px] text-zinc-500 block mb-1">
                                  1RM base (kg)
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
                                  Obiettivo finale (kg)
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
                                  { id: 'auto', label: `Auto (${activeAutoStep}kg)` },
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
                                  {lift.latestEstimated1RM} kg
                                </span>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Frequency adjustment */}
                  <div className="bg-zinc-900/80 border border-zinc-800 rounded-2xl p-3.5 flex items-center justify-between gap-3">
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

                  {/* Stop Progression Zone */}
                  <div className="pt-2">
                    {!confirmStop ? (
                      <button
                        type="button"
                        onClick={() => setConfirmStop(true)}
                        className="w-full py-2.5 rounded-xl bg-red-500/10 hover:bg-red-500/15 border border-red-500/20 text-red-400 text-xs font-medium flex items-center justify-center gap-1.5 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Interrompi progressione attiva
                      </button>
                    ) : (
                      <div className="p-3.5 rounded-2xl bg-red-950/30 border border-red-500/40 space-y-2.5">
                        <div className="flex items-start gap-2 text-xs text-red-200">
                          <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                          <span>
                            Interrompere la progressione? Le sedute già concluse resteranno salvate nello storico.
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => setConfirmStop(false)}
                            className="py-2 rounded-xl bg-zinc-800 text-zinc-200 text-xs font-medium"
                          >
                            Annulla
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              stopProgressionPlan();
                              setConfirmStop(false);
                              onClose();
                            }}
                            className="py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-semibold"
                          >
                            Sì, Interrompi
                          </button>
                        </div>
                      </div>
                    )}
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

                  {activeProgram.weeks.map(week => {
                    const liftForPreview =
                      activeProgression.lifts[previewLiftIdx] || activeProgression.lifts[0];
                    const isCurrentWeek = week.weekNumber === activeProgression.currentWeek;
                    const visibleDays = week.days.slice(0, activeProgression.daysPerWeek);
                    const weekRefMax = liftForPreview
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
                                Rif. {weekRefMax}kg
                              </span>
                            )}
                            {isCurrentWeek && (
                              <span className="text-[10px] font-semibold text-emerald-400">
                                In corso
                              </span>
                            )}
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
                                      G{day.dayNumber} · {day.label}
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
                                  {liftForPreview && (
                                    <div className="text-[11px] font-mono text-emerald-400/90 tabular-nums">
                                      {formatBlocksWithKg(
                                        day.blocks,
                                        liftForPreview,
                                        week.weekNumber,
                                        activeProgression.totalWeeks
                                      )}
                                    </div>
                                  )}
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
                            setSelectedApproachId(prog.id);
                            setDaysPerWeek(prog.defaultDaysPerWeek);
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
                                Vedi schema percentuali (Settimane 1–{prog.totalWeeks})
                              </span>
                              <ChevronDown
                                className={`w-3.5 h-3.5 transition-transform ${
                                  showProgramPreview ? 'rotate-180' : ''
                                }`}
                              />
                            </button>

                            {showProgramPreview && (
                              <div className="mt-2.5 space-y-1.5 pt-2 border-t border-zinc-800/70">
                                {prog.weeks.map(w => (
                                  <div
                                    key={w.weekNumber}
                                    className="flex items-baseline justify-between gap-2 text-[11px]"
                                  >
                                    <span className="text-zinc-400 shrink-0">
                                      Sett. {w.weekNumber} ({w.methodTag})
                                    </span>
                                    <span className="font-mono text-zinc-200 text-right tabular-nums">
                                      {formatBlocksCompact(w.days[0].blocks)}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* Step 2: Weekly Frequency */}
              <section className="space-y-2">
                <div className="flex items-baseline justify-between">
                  <h3 className="text-xs font-semibold text-zinc-400">
                    2. Sedute a settimana
                  </h3>
                  <span className="text-[11px] text-zinc-500">
                    {daysPerWeek === 1
                      ? 'Solo seduta principale'
                      : daysPerWeek === 2
                      ? 'Principale + Richiamo tecnico'
                      : 'Principale + Tecnico + Dinamico'}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { n: 1, sub: 'Principale' },
                    { n: 2, sub: '+ Tecnico' },
                    { n: 3, sub: '+ Dinamico' }
                  ].map(item => (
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
              </section>

              {/* Step 3: Select Lifts of Interest */}
              <section className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-zinc-400">
                    3. Seleziona le alzate ({selectedLifts.length})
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
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={e => setSearchQuery(e.target.value)}
                        placeholder="Cerca esercizio (es. stacco, front squat, dip...)"
                        className="w-full h-9 pl-8 pr-3 rounded-xl bg-zinc-950 border border-zinc-800 text-xs text-white placeholder:text-zinc-600 focus:outline-none focus:border-emerald-500"
                      />
                    </div>
                    <div className="max-h-40 overflow-y-auto divide-y divide-zinc-800/60">
                      {filteredSearchVariants.map(v => {
                        const active = selectedLifts.some(l => l.variantId === v.id);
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
                            <span className="text-[10px] text-zinc-500 capitalize">
                              {active ? 'Selezionato' : v.muscleGroup.replace('_', ' ')}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </section>

              {/* Step 4: Quantitative Goals per Selected Lift */}
              <section className="space-y-2.5">
                <h3 className="text-xs font-semibold text-zinc-400">
                  4. Fissa gli obiettivi quantitativi (1RM → Obiettivo)
                </h3>

                {selectedLifts.length === 0 ? (
                  <div className="bg-zinc-900/60 border border-dashed border-zinc-800 rounded-2xl p-5 text-center text-xs text-zinc-500">
                    Seleziona almeno un'alzata qui sopra per impostare i carichi obiettivo.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {selectedLifts.map(lift => {
                      const week1 = selectedProgram.weeks[0];
                      const weekMid =
                        selectedProgram.weeks[Math.min(3, selectedProgram.weeks.length - 1)];
                      const weekLast = selectedProgram.weeks[selectedProgram.weeks.length - 1];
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
                            <div className="flex items-center gap-2 min-w-0">
                              <Target className="w-4 h-4 text-emerald-400 shrink-0" />
                              <span className="text-sm font-semibold text-white truncate">
                                {lift.variantName}
                              </span>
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
                                1RM attuale stimato (kg)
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
                                Obiettivo target (kg)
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
                              {deltaKg >= 0 ? `+${deltaKg} kg` : `${deltaKg} kg`}
                            </span>
                          </div>

                          {/* Precision / Rounding Increment Selector */}
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] text-zinc-500">Scatto carichi</span>
                            <div className="flex items-center gap-1 bg-zinc-950 p-0.5 rounded-lg border border-zinc-800">
                              {[
                                { id: 'auto', label: `Auto (${autoStep}kg)` },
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
                          <div className="pt-2 border-t border-zinc-800/80 space-y-1 text-[11px] font-mono tabular-nums">
                            <div className="flex items-baseline justify-between gap-2">
                              <span className="text-zinc-500 font-sans">Sett. 1 (G1):</span>
                              <span className="text-zinc-300 text-right">
                                {formatBlocksWithKg(
                                  week1.days[0].blocks,
                                  lift,
                                  1,
                                  selectedProgram.totalWeeks
                                )}
                              </span>
                            </div>
                            <div className="flex items-baseline justify-between gap-2">
                              <span className="text-zinc-500 font-sans">
                                Sett. {weekMid.weekNumber} (G1):
                              </span>
                              <span className="text-zinc-200 text-right">
                                {formatBlocksWithKg(
                                  weekMid.days[0].blocks,
                                  lift,
                                  weekMid.weekNumber,
                                  selectedProgram.totalWeeks
                                )}
                              </span>
                            </div>
                            <div className="flex items-baseline justify-between gap-2">
                              <span className="text-zinc-500 font-sans">
                                Sett. {weekLast.weekNumber} (Test):
                              </span>
                              <span className="text-emerald-400/90 text-right">
                                {formatBlocksWithKg(
                                  weekLast.days[0].blocks,
                                  lift,
                                  weekLast.weekNumber,
                                  selectedProgram.totalWeeks
                                )}
                              </span>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            </div>

            {/* Setup Footer CTAs */}
            <div className="px-4 py-3 border-t border-zinc-800 bg-zinc-900/95 grid grid-cols-2 gap-2.5 shrink-0">
              <button
                type="button"
                disabled={selectedLifts.length === 0}
                onClick={() => handleCreatePlan(false)}
                className="h-11 rounded-xl bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-zinc-200 font-semibold text-xs transition-colors"
              >
                Salva Piano
              </button>
              <button
                type="button"
                disabled={selectedLifts.length === 0}
                onClick={() => handleCreatePlan(true)}
                className="h-11 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-zinc-950 font-bold text-xs flex items-center justify-center gap-1.5 transition-colors"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>Inizia & Avvia</span>
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
