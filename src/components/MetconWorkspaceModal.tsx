import React, { useEffect, useId, useMemo, useReducer, useRef, useState } from 'react';
import { AlertTriangle, BookOpen, PenLine } from 'lucide-react';
import { useWorkout } from '../context/WorkoutContext';
import type {
  ExerciseVariant,
  MetconConfig,
  MetconResultLog,
  MetconUserInventory,
  WorkoutRoutine,
  WorkoutSessionLog
} from '../types/workout';
import { analyzeMetconContext } from '../utils/metconContextAnalyzer';
import {
  createRoutineMetconContextSnapshot,
  hasMetconExecutionEvidence
} from '../utils/metconContextLifecycle';
import {
  parseCustomDurationMinutesInput,
  resolveInitialMaxMetconDurationMin
} from '../utils/metconDurationPolicy';
import {
  generateRandomMetcon,
  isIntervalGeneratedMetcon,
  toMetconResultLog,
  type AnyGeneratedMetcon
} from '../utils/metconGenerator';
import { buildIntervalExecutionPlan } from '../utils/intervalEngine';
import { formatMetconInventorySummary } from '../utils/metconInventoryLabels';
import {
  extractMetconUiDiagnostics,
  type MetconGenerationUiOptions
} from '../utils/metconUiOptions';
import {
  applyExecutedSessionMetcon,
  applyPlannedMetconToRoutine,
  applyStandaloneMetcon
} from '../utils/metconWorkspaceAdapter';
import {
  createInitialMetconWorkspaceState,
  metconWorkspaceReducer,
  type MetconGeneratorFilterDraft,
  type MetconWorkspaceContextMode,
  type MetconWorkspaceTab
} from '../utils/metconWorkspaceState';
import { MetconInventoryModal } from './MetconInventoryModal';
import { MetconGeneratePanel } from './metconWorkspace/MetconGeneratePanel';
import { MetconWorkspaceFooter } from './metconWorkspace/MetconWorkspaceFooter';
import { MetconWorkspaceHeader } from './metconWorkspace/MetconWorkspaceHeader';
import { MetconWorkspaceNavigation } from './metconWorkspace/MetconWorkspaceNavigation';
import { ModalShell } from './ui/ModalShell';

export interface MetconWorkspaceModalProps {
  isOpen: boolean;
  onClose: () => void;
  contextMode?: MetconWorkspaceContextMode;
  routine?: WorkoutRoutine;
  session?: WorkoutSessionLog;
  existingMetcon?: MetconResultLog | null;
  existingMetconId?: string;
  initialTab?: MetconWorkspaceTab;
  initialFilters?: Partial<MetconGeneratorFilterDraft>;
  initialOptions?: MetconGenerationUiOptions;
  onApplied?: (result: {
    contextMode: MetconWorkspaceContextMode;
    action: 'start_standalone' | 'save_routine' | 'apply_planned' | 'apply_executed';
    routineId?: string;
  }) => void;
  onStartStandaloneSession?: (metcon: MetconResultLog, sessionTitle?: string) => void;
  onApplyToRoutine?: (routineId: string, metconConfig: MetconConfig) => void;
  onUpdateActiveSessionMetcon?: (metcon: MetconResultLog) => void;
}

function buildDeterministicContextKey(params: {
  contextMode: MetconWorkspaceContextMode;
  inventory: MetconUserInventory | undefined;
  playedVolleyballFriday: boolean;
  variants: readonly ExerciseVariant[];
  session?: WorkoutSessionLog;
}): string {
  const { contextMode, inventory, playedVolleyballFriday, variants, session } = params;
  const invPart = inventory
    ? JSON.stringify({
        s: inventory.availabilityState,
        p: inventory.presetId ?? null,
        c: Boolean(inventory.isCustomized),
        eq: [...(inventory.availableEquipment ?? [])].sort(),
        env: [...(inventory.availableEnvironment ?? [])].sort()
      })
    : 'none';
  const variantSig = `${variants.length}:${variants.reduce((acc, v) => acc + (v.isArchived ? 0 : 1), 0)}`;
  const sessionSig =
    contextMode === 'executed' && session
      ? `${session.id}:${session.exerciseLogs?.length ?? 0}:${session.cardioLog ? 1 : 0}`
      : 'no-session';
  return `${contextMode}|${invPart}|vb:${playedVolleyballFriday ? 1 : 0}|v:${variantSig}|ses:${sessionSig}`;
}

function resolvePlannedFallbackId(params: {
  existingMetconId?: string;
  lastGeneratedResult: AnyGeneratedMetcon | null;
}): string {
  if (typeof params.existingMetconId === 'string' && params.existingMetconId.trim().length > 0) {
    return params.existingMetconId.trim();
  }
  if (params.lastGeneratedResult && typeof params.lastGeneratedResult.id === 'string' && params.lastGeneratedResult.id.trim().length > 0) {
    return `metcon_${params.lastGeneratedResult.id.trim()}`;
  }
  const randomSuffix = Math.random().toString(36).slice(2, 8);
  return `metcon_${Date.now()}_${randomSuffix}`;
}

function getIntervalPersistenceBlockedReason(draft: MetconResultLog | null): string | null {
  if (!draft || draft.type !== 'interval') return null;
  if (!draft.intervalSequence) {
    return 'Blocco a intervalli privo di sequenza valida: non salvabile in scheda.';
  }
  const planRes = buildIntervalExecutionPlan(draft.intervalSequence);
  if (!planRes.ok) {
    return 'Sequenza a intervalli non valida: non salvabile in scheda.';
  }
  const summary = planRes.value.durationSummary;
  if (
    summary.durationEvaluability !== 'evaluable' ||
    typeof summary.prescribedDurationSec !== 'number' ||
    !Number.isFinite(summary.prescribedDurationSec) ||
    summary.prescribedDurationSec <= 0
  ) {
    return 'Durata prescritta non determinabile: il blocco a intervalli non può essere salvato in scheda.';
  }
  return null;
}

export const MetconWorkspaceModal: React.FC<MetconWorkspaceModalProps> = ({
  isOpen,
  onClose,
  contextMode = 'standalone',
  routine,
  session,
  existingMetcon = null,
  existingMetconId,
  initialTab,
  initialFilters,
  initialOptions,
  onApplied,
  onStartStandaloneSession,
  onApplyToRoutine,
  onUpdateActiveSessionMetcon
}) => {
  const {
    routines,
    variants,
    metconInventory,
    playedVolleyballFriday,
    applyMetconToRoutine,
    startMetconWorkout
  } = useWorkout();

  const titleId = useId();
  const navIdPrefix = useId();

  const [state, dispatch] = useReducer(
    metconWorkspaceReducer,
    undefined,
    () =>
      createInitialMetconWorkspaceState({
        contextMode,
        existingMetcon,
        initialTab,
        initialFilters,
        initialOptions,
        currentContextSnapshot:
          contextMode === 'planned' && routine
            ? createRoutineMetconContextSnapshot({
                routine,
                genOptions: initialOptions ?? {
                  profileId: undefined,
                  intensity: undefined,
                  userLevel: 'intermediate'
                },
                inventory: metconInventory,
                playedVolleyballFriday,
                variants
              })
            : null
      })
  );

  const [customDurationError, setCustomDurationError] = useState<string | null>(null);
  const [generationErrorStatus, setGenerationErrorStatus] = useState<string | null>(null);
  const [adapterError, setAdapterError] = useState<string | null>(null);
  const [appliedFeedback, setAppliedFeedback] = useState<string | null>(null);
  const [showInventoryModal, setShowInventoryModal] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [selectedRoutineId, setSelectedRoutineId] = useState<string>(
    () => routines.find(r => !r.isRestDay)?.id || routines[0]?.id || ''
  );
  const [pendingOverwriteConfirm, setPendingOverwriteConfirm] = useState<{
    kind: 'generate' | 'apply_executed';
    generated?: AnyGeneratedMetcon;
    draftMetcon?: MetconResultLog;
    diagnostics?: ReturnType<typeof extractMetconUiDiagnostics> | null;
  } | null>(null);

  const proposalContextKeyRef = useRef<string | null>(null);
  const wasOpenRef = useRef<boolean>(false);

  const currentContextKey = useMemo(
    () =>
      buildDeterministicContextKey({
        contextMode,
        inventory: metconInventory,
        playedVolleyballFriday,
        variants,
        session
      }),
    [contextMode, metconInventory, playedVolleyballFriday, variants, session]
  );

  const currentRoutineSnapshot = useMemo(() => {
    if (contextMode !== 'planned' || !routine) return null;
    return createRoutineMetconContextSnapshot({
      routine,
      genOptions: state.generatorOptions,
      inventory: metconInventory,
      playedVolleyballFriday,
      variants
    });
  }, [contextMode, routine, state.generatorOptions, metconInventory, playedVolleyballFriday, variants]);

  const inventorySummary = useMemo(
    () => formatMetconInventorySummary(metconInventory),
    [metconInventory]
  );
  const isInventoryBlocked =
    inventorySummary.stateKind === 'unspecified' || inventorySummary.stateKind === 'invalid';

  // Reset transient UI feedback when closing/re-opening
  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      wasOpenRef.current = true;
      setAdapterError(null);
      setGenerationErrorStatus(null);
      setAppliedFeedback(null);
      setPendingOverwriteConfirm(null);
      if (!selectedRoutineId) {
        const defaultId = routines.find(r => !r.isRestDay)?.id || routines[0]?.id || '';
        if (defaultId) setSelectedRoutineId(defaultId);
      }
    } else if (!isOpen && wasOpenRef.current) {
      wasOpenRef.current = false;
      setShowInventoryModal(false);
      setPendingOverwriteConfirm(null);
      setAppliedFeedback(null);
      setAdapterError(null);
    }
  }, [isOpen, routines, selectedRoutineId]);

  // Mark proposal stale (D3) on context changes WITHOUT auto-regenerating
  useEffect(() => {
    if (contextMode === 'planned' && currentRoutineSnapshot) {
      dispatch({
        type: 'MARK_CONTEXT_CHANGED',
        contextSnapshot: currentRoutineSnapshot
      });
      return;
    }

    const hasProposal = proposalContextKeyRef.current !== null && state.draftOrigin === 'generated';
    if (!hasProposal) return;

    const changed = proposalContextKeyRef.current !== currentContextKey;
    if (changed !== state.isProposalStale) {
      dispatch({
        type: 'MARK_CONTEXT_CHANGED',
        contextSnapshot: null,
        hasContextChanged: changed
      });
    }
  }, [
    contextMode,
    currentRoutineSnapshot,
    currentContextKey,
    state.draftOrigin,
    state.isProposalStale
  ]);

  const maxDurationMin = resolveInitialMaxMetconDurationMin();

  const handleSelectQuickDuration = (value: number | 'random') => {
    setCustomDurationError(null);
    setAdapterError(null);
    dispatch({
      type: 'UPDATE_GENERATOR_FILTERS',
      patch: {
        durationFilter: value,
        customDurationInput: value === 'random' ? '' : String(value)
      }
    });
  };

  const handleChangeCustomDuration = (raw: string) => {
    setAdapterError(null);
    const parsed = parseCustomDurationMinutesInput(raw);
    if (!parsed.ok) {
      setCustomDurationError(parsed.error);
      dispatch({
        type: 'UPDATE_GENERATOR_FILTERS',
        patch: { customDurationInput: raw }
      });
      return;
    }
    if (typeof parsed.value === 'number' && parsed.value > maxDurationMin) {
      setCustomDurationError(
        `La durata massima iniziale per il blocco Metcon è ${maxDurationMin} min.`
      );
      dispatch({
        type: 'UPDATE_GENERATOR_FILTERS',
        patch: { customDurationInput: raw }
      });
      return;
    }
    setCustomDurationError(null);
    dispatch({
      type: 'UPDATE_GENERATOR_FILTERS',
      patch: {
        customDurationInput: raw,
        durationFilter: parsed.value
      }
    });
  };

  const commitGeneratedProposal = (
    generated: AnyGeneratedMetcon,
    draftMetcon: MetconResultLog,
    diagnostics: ReturnType<typeof extractMetconUiDiagnostics> | null,
    confirmOverwriteExecutionEvidence: boolean
  ) => {
    proposalContextKeyRef.current = currentContextKey;
    dispatch({
      type: 'COMMIT_GENERATED_PROPOSAL',
      generated,
      draftMetcon,
      diagnostics,
      contextSnapshot: currentRoutineSnapshot,
      confirmOverwriteExecutionEvidence
    });
    setGenerationErrorStatus(null);
    setAdapterError(null);
    setAppliedFeedback(null);
    setPendingOverwriteConfirm(null);
  };

  const handleGenerate = () => {
    if (isGenerating) return;
    setAdapterError(null);
    setAppliedFeedback(null);

    if (isInventoryBlocked) {
      setGenerationErrorStatus(
        inventorySummary.stateKind === 'invalid'
          ? 'inventory_invalid'
          : 'inventory_unspecified'
      );
      return;
    }

    if (customDurationError !== null) {
      return;
    }

    setIsGenerating(true);
    try {
      const contextAnalysis =
        contextMode === 'planned' && routine
          ? analyzeMetconContext(
              {
                mode: 'planned',
                routine,
                context: { inventory: metconInventory, playedVolleyballFriday }
              },
              variants
            )
          : contextMode === 'executed' && session
            ? analyzeMetconContext(
                {
                  mode: 'executed',
                  session,
                  context: { inventory: metconInventory, playedVolleyballFriday }
                },
                variants
              )
            : analyzeMetconContext(
                {
                  mode: 'standalone',
                  context: { inventory: metconInventory, playedVolleyballFriday }
                },
                variants
              );

      const generated = generateRandomMetcon({
        mode: contextMode,
        variants,
        inventory: metconInventory,
        contextAnalysis,
        durationMin:
          state.generatorFilters.durationFilter === 'random'
            ? undefined
            : state.generatorFilters.durationFilter,
        functionalCount:
          state.generatorFilters.functionalCountFilter === 'random'
            ? undefined
            : state.generatorFilters.functionalCountFilter,
        preferredType: state.generatorFilters.typeFilter,
        bodyweightOnly: state.generatorFilters.bodyweightOnlyFilter,
        profileId: state.generatorOptions.profileId,
        intensity: state.generatorOptions.intensity,
        userLevel: state.generatorOptions.userLevel
      });

      if (isIntervalGeneratedMetcon(generated)) {
        setGenerationErrorStatus('invalid_options');
        return;
      }

      if (generated.status !== 'complete') {
        setGenerationErrorStatus(generated.status);
        return;
      }

      const draftMetcon = toMetconResultLog(generated, variants);
      const diagnostics = extractMetconUiDiagnostics(generated);

      if (contextMode === 'executed' && state.initialHadExecutionEvidence) {
        setPendingOverwriteConfirm({
          kind: 'generate',
          generated,
          draftMetcon,
          diagnostics
        });
        return;
      }

      commitGeneratedProposal(generated, draftMetcon, diagnostics, false);
    } catch {
      setGenerationErrorStatus('insufficient_candidates');
    } finally {
      setIsGenerating(false);
    }
  };

  const hasValidDraft =
    state.draftMetcon !== null &&
    (state.lastGeneratedResult === null || state.lastGeneratedResult.status === 'complete');

  const intervalPersistenceBlockedReason = useMemo(
    () => getIntervalPersistenceBlockedReason(state.draftMetcon),
    [state.draftMetcon]
  );

  const canSaveToRoutine = hasValidDraft && intervalPersistenceBlockedReason === null;
  const canApplyPrimary =
    contextMode === 'planned' ? canSaveToRoutine : hasValidDraft;

  const handleStartStandaloneSession = () => {
    if (!state.draftMetcon || !hasValidDraft) return;
    setAdapterError(null);
    const res = applyStandaloneMetcon({
      draft: state.draftMetcon,
      draftOrigin: state.draftOrigin,
      hasStructuralManualEdits: state.hasStructuralManualEdits,
      lastGeneratedResult: state.lastGeneratedResult,
      variants,
      sessionTitle: state.draftMetcon.title,
      callbacks: {
        startMetconWorkout: onStartStandaloneSession ?? startMetconWorkout
      }
    });
    if (!res.ok) {
      setAdapterError(res.message);
      return;
    }
    onApplied?.({ contextMode: 'standalone', action: 'start_standalone' });
    onClose();
  };

  const handleSaveToSelectedRoutine = () => {
    if (!state.draftMetcon || !canSaveToRoutine || !selectedRoutineId) return;
    setAdapterError(null);
    const fallbackId = resolvePlannedFallbackId({
      existingMetconId,
      lastGeneratedResult: state.lastGeneratedResult
    });
    const res = applyPlannedMetconToRoutine({
      routineId: selectedRoutineId,
      draft: state.draftMetcon,
      draftOrigin: state.draftOrigin,
      hasStructuralManualEdits: state.hasStructuralManualEdits,
      lastGeneratedResult: state.lastGeneratedResult,
      variants,
      fallbackId,
      callbacks: {
        applyMetconToRoutine: onApplyToRoutine ?? applyMetconToRoutine
      }
    });
    if (!res.ok) {
      setAdapterError(res.message);
      return;
    }
    const targetRoutineName = routines.find(r => r.id === selectedRoutineId)?.title;
    setAppliedFeedback(
      targetRoutineName
        ? `Proposta salvata nella scheda «${targetRoutineName}».`
        : 'Proposta salvata nella scheda.'
    );
    onApplied?.({
      contextMode: 'standalone',
      action: 'save_routine',
      routineId: selectedRoutineId
    });
  };

  const handleApplyPlanned = () => {
    if (!state.draftMetcon || !canSaveToRoutine) return;
    const targetRoutineId = routine?.id || selectedRoutineId;
    setAdapterError(null);
    const fallbackId = resolvePlannedFallbackId({
      existingMetconId,
      lastGeneratedResult: state.lastGeneratedResult
    });
    const res = applyPlannedMetconToRoutine({
      routineId: targetRoutineId,
      draft: state.draftMetcon,
      draftOrigin: state.draftOrigin,
      hasStructuralManualEdits: state.hasStructuralManualEdits,
      lastGeneratedResult: state.lastGeneratedResult,
      variants,
      fallbackId,
      callbacks: {
        applyMetconToRoutine: onApplyToRoutine ?? applyMetconToRoutine
      }
    });
    if (!res.ok) {
      setAdapterError(res.message);
      return;
    }
    onApplied?.({
      contextMode: 'planned',
      action: 'apply_planned',
      routineId: targetRoutineId
    });
    onClose();
  };

  const executeApplyToSession = (confirmOverwriteExecutionEvidence: boolean) => {
    if (!state.draftMetcon) return;
    setAdapterError(null);
    const currentSessionMetcon = existingMetcon ?? undefined;
    const isReplacing = state.draftOrigin === 'generated';
    const res = applyExecutedSessionMetcon({
      currentSessionMetcon,
      draft: state.draftMetcon,
      sourceAction: isReplacing ? 'replace' : 'edit',
      draftOrigin: state.draftOrigin,
      hasStructuralManualEdits: state.hasStructuralManualEdits,
      lastGeneratedResult: state.lastGeneratedResult,
      variants,
      confirmOverwriteExecutionEvidence,
      callbacks: {
        updateActiveSessionMetcon:
          onUpdateActiveSessionMetcon ?? (() => undefined)
      }
    });
    if (!res.ok) {
      if (res.code === 'execution_evidence_protected') {
        setPendingOverwriteConfirm({ kind: 'apply_executed' });
        return;
      }
      setAdapterError(res.message);
      return;
    }
    setPendingOverwriteConfirm(null);
    onApplied?.({ contextMode: 'executed', action: 'apply_executed' });
    onClose();
  };

  const handleApplyExecuted = () => {
    if (!state.draftMetcon || !hasValidDraft) return;
    const currentSessionMetcon = existingMetcon ?? undefined;
    const isReplacing = state.draftOrigin === 'generated';
    if (isReplacing && hasMetconExecutionEvidence(currentSessionMetcon)) {
      setPendingOverwriteConfirm({ kind: 'apply_executed' });
      return;
    }
    executeApplyToSession(false);
  };

  const handleConfirmOverwrite = () => {
    if (!pendingOverwriteConfirm) return;
    if (
      pendingOverwriteConfirm.kind === 'generate' &&
      pendingOverwriteConfirm.generated &&
      pendingOverwriteConfirm.draftMetcon
    ) {
      commitGeneratedProposal(
        pendingOverwriteConfirm.generated,
        pendingOverwriteConfirm.draftMetcon,
        pendingOverwriteConfirm.diagnostics ?? null,
        true
      );
      return;
    }
    if (pendingOverwriteConfirm.kind === 'apply_executed') {
      executeApplyToSession(true);
    }
  };

  const returnToGenerate = () => {
    dispatch({ type: 'SWITCH_TAB', tab: 'generate' });
  };

  return (
    <>
      <ModalShell
        isOpen={isOpen}
        onClose={onClose}
        ariaLabelledBy={titleId}
        size="lg"
        placement="center"
        closeOnBackdrop
        closeOnEscape
        panelClassName="bg-zinc-950 border border-zinc-800 rounded-2xl w-full max-h-[92vh] flex flex-col overflow-hidden shadow-2xl"
      >
        <MetconWorkspaceHeader
          titleId={titleId}
          contextMode={contextMode}
          routineName={routine?.title}
          sessionTitle={session?.routineTitle}
          onClose={onClose}
        />

        <MetconWorkspaceNavigation
          activeTab={state.activeTab}
          onSelectTab={tab => dispatch({ type: 'SWITCH_TAB', tab })}
          idPrefix={navIdPrefix}
        />

        <div className="flex-1 min-h-0 overflow-y-auto px-4 py-4 space-y-4">
          {adapterError && (
            <div
              role="alert"
              data-testid="workspace-adapter-error"
              className="p-3 rounded-xl bg-red-500/10 border border-red-500/35 flex items-start gap-2 text-xs text-red-200 leading-snug"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{adapterError}</span>
            </div>
          )}

          {pendingOverwriteConfirm && (
            <div
              role="alertdialog"
              aria-label="Conferma sostituzione Metcon"
              data-testid="workspace-overwrite-confirm"
              className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/40 space-y-3"
            >
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="space-y-1 min-w-0">
                  <p className="text-xs font-semibold text-amber-200">
                    La seduta contiene già dati di esecuzione
                  </p>
                  <p className="text-xs text-zinc-200 leading-snug">
                    Confermando sostituirai il Metcon corrente della seduta attiva. I tuoi filtri resteranno invariati.
                  </p>
                </div>
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPendingOverwriteConfirm(null)}
                  className="min-h-[44px] px-3.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-semibold transition-colors"
                >
                  Annulla
                </button>
                <button
                  type="button"
                  onClick={handleConfirmOverwrite}
                  className="min-h-[44px] px-3.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-bold transition-colors"
                >
                  Conferma sostituzione
                </button>
              </div>
            </div>
          )}

          {state.activeTab === 'generate' && (
            <div
              id={`${navIdPrefix}-panel-generate`}
              role="tabpanel"
              aria-labelledby={`${navIdPrefix}-tab-generate`}
            >
              <MetconGeneratePanel
                contextMode={contextMode}
                inventory={metconInventory}
                playedVolleyballFriday={playedVolleyballFriday}
                filters={state.generatorFilters}
                options={state.generatorOptions}
                customDurationError={customDurationError}
                draftMetcon={state.draftMetcon}
                lastGeneratedResult={state.lastGeneratedResult}
                diagnostics={state.diagnostics}
                proposalRevision={state.proposalRevision}
                isProposalStale={state.isProposalStale}
                generationErrorStatus={generationErrorStatus}
                isInventoryBlocked={isInventoryBlocked}
                isGenerating={isGenerating}
                onOpenInventory={() => setShowInventoryModal(true)}
                onChangeFilters={patch => {
                  setAdapterError(null);
                  dispatch({ type: 'UPDATE_GENERATOR_FILTERS', patch });
                }}
                onChangeCustomDuration={handleChangeCustomDuration}
                onSelectQuickDuration={handleSelectQuickDuration}
                onChangeOptions={options => {
                  setAdapterError(null);
                  dispatch({ type: 'UPDATE_GENERATOR_OPTIONS', options });
                }}
                onGenerate={handleGenerate}
              />
            </div>
          )}

          {state.activeTab === 'catalog' && (
            <div
              id={`${navIdPrefix}-panel-catalog`}
              role="tabpanel"
              aria-labelledby={`${navIdPrefix}-tab-catalog`}
              data-testid="workspace-catalog-placeholder"
              className="py-10 px-4 text-center space-y-3"
            >
              <BookOpen className="w-8 h-8 text-zinc-500 mx-auto" aria-hidden="true" />
              <div className="space-y-1 max-w-xs mx-auto">
                <h3 className="text-sm font-semibold text-white">
                  Catalogo WOD non ancora integrato in questa vista
                </h3>
                <p className="text-xs text-zinc-400 leading-relaxed">
                  Puoi tornare alla generazione in qualsiasi momento: la tua proposta e i tuoi filtri restano conservati.
                </p>
              </div>
              <button
                type="button"
                onClick={returnToGenerate}
                className="min-h-[44px] px-4 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-100 border border-zinc-700 text-xs font-semibold transition-colors"
              >
                Torna a Genera
              </button>
            </div>
          )}

          {state.activeTab === 'edit' && (
            <div
              id={`${navIdPrefix}-panel-edit`}
              role="tabpanel"
              aria-labelledby={`${navIdPrefix}-tab-edit`}
              data-testid="workspace-edit-placeholder"
              className="py-10 px-4 text-center space-y-3"
            >
              <PenLine className="w-8 h-8 text-zinc-500 mx-auto" aria-hidden="true" />
              <div className="space-y-1 max-w-xs mx-auto">
                <h3 className="text-sm font-semibold text-white">
                  Creazione e modifica manuale non ancora integrate in questa vista
                </h3>
                <p className="text-xs text-zinc-400 leading-relaxed">
                  Puoi tornare alla generazione in qualsiasi momento: la tua proposta e i tuoi filtri restano conservati.
                </p>
              </div>
              <button
                type="button"
                onClick={returnToGenerate}
                className="min-h-[44px] px-4 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-100 border border-zinc-700 text-xs font-semibold transition-colors"
              >
                Torna a Genera
              </button>
            </div>
          )}
        </div>

        <MetconWorkspaceFooter
          contextMode={contextMode}
          routines={routines}
          selectedRoutineId={selectedRoutineId}
          onChangeSelectedRoutineId={setSelectedRoutineId}
          canApply={canApplyPrimary}
          canSaveToRoutine={canSaveToRoutine}
          applyDisabledReason={
            contextMode === 'planned' ? intervalPersistenceBlockedReason : null
          }
          saveToRoutineDisabledReason={intervalPersistenceBlockedReason}
          appliedFeedback={appliedFeedback}
          onStartStandaloneSession={handleStartStandaloneSession}
          onSaveToSelectedRoutine={handleSaveToSelectedRoutine}
          onApplyPlanned={handleApplyPlanned}
          onApplyExecuted={handleApplyExecuted}
        />
      </ModalShell>

      <MetconInventoryModal
        isOpen={isOpen && showInventoryModal}
        onClose={() => setShowInventoryModal(false)}
      />
    </>
  );
};
