import React, { useEffect, useId, useRef, useState } from 'react';
import { useWorkout } from '../context/WorkoutContext';
import {
  AnyGeneratedMetcon,
  GeneratedMetcon,
  generateRandomMetcon,
  isIntervalGeneratedMetcon,
  toMetconConfig,
  toMetconResultLog
} from '../utils/metconGenerator';
import {
  ExerciseVariant,
  MetconMovementItem,
  MetconResultLog,
  MetconUserInventory
} from '../types/workout';
import { analyzeMetconContext } from '../utils/metconContextAnalyzer';
import {
  formatMetconGenerationFeedback,
  type MetconGeneratorStatus
} from '../utils/metconFeedback';
import {
  areMetconGenerationOptionsSnapshotsEqual,
  createDefaultMetconUiOptions,
  createMetconGenerationOptionsSnapshot,
  extractMetconUiDiagnostics,
  hasCustomMetconUiOptions,
  type MetconGenerationOptionsSnapshot,
  type MetconGenerationUiOptions,
  type MetconUiDiagnosticsState
} from '../utils/metconUiOptions';
import {
  getContextualDurationQuickOptions,
  parseCustomDurationMinutesInput
} from '../utils/metconDurationPolicy';
import {
  MetconGenerationDiagnosticsBanner,
  MetconGenerationOptionsPanel
} from './MetconGenerationOptionsPanel';
import { MetconInventoryModal } from './MetconInventoryModal';
import { ModalCloseButton, ModalShell } from './ui/ModalShell';
import {
  Flame,
  Dices,
  RefreshCw,
  Clock,
  Play,
  Check,
  Calendar,
  Sparkles,
  Sliders,
  ChevronDown,
  ChevronUp,
  Edit3,
  AlertTriangle,
  Activity,
  Repeat
} from 'lucide-react';

export interface MetconGeneratorCustomizePayload {
  readonly metconLog: MetconResultLog;
  readonly diagnostics: MetconUiDiagnosticsState | null;
  readonly generationOptionsSnapshot: MetconGenerationOptionsSnapshot;
  readonly currentGenerationOptions: MetconGenerationOptionsSnapshot;
}

interface MetconGeneratorModalProps {
  isOpen: boolean;
  onClose: () => void;
  onStartSession?: () => void;
  onCustomize?: (
    metcon: MetconResultLog,
    payload?: MetconGeneratorCustomizePayload
  ) => void;
}

interface GeneratorProposalState {
  readonly metcon: GeneratedMetcon;
  readonly diagnostics: MetconUiDiagnosticsState | null;
  readonly optionsSnapshot: MetconGenerationOptionsSnapshot | null;
  readonly revision: number | null;
}

function buildStandaloneGenerationFromSnapshot(params: {
  snapshot: MetconGenerationOptionsSnapshot;
  inventory: MetconUserInventory | undefined;
  playedVolleyballFriday: boolean;
  variants: ExerciseVariant[];
}): AnyGeneratedMetcon {
  const { snapshot, inventory, playedVolleyballFriday, variants } = params;
  const contextAnalysis = analyzeMetconContext(
    {
      mode: 'standalone',
      context: { inventory, playedVolleyballFriday }
    },
    variants
  );
  return generateRandomMetcon({
    mode: 'standalone',
    variants,
    inventory,
    contextAnalysis,
    durationMin:
      snapshot.durationFilter === 'random' ? undefined : snapshot.durationFilter,
    functionalCount:
      snapshot.functionalCountFilter === 'random'
        ? undefined
        : snapshot.functionalCountFilter,
    preferredType: snapshot.typeFilter,
    bodyweightOnly: snapshot.bodyweightOnlyFilter,
    profileId: snapshot.profileId,
    intensity: snapshot.intensity,
    userLevel: snapshot.userLevel
  });
}

function resolveDisplayCardioMovements(
  metcon: Pick<GeneratedMetcon, 'cardioMovements' | 'cardioMovement'>
): readonly MetconMovementItem[] {
  if (Array.isArray(metcon.cardioMovements)) {
    return metcon.cardioMovements;
  }
  return metcon.cardioMovement ? [metcon.cardioMovement] : [];
}

function createInitialUnconfiguredMetcon(inventory?: MetconUserInventory): GeneratedMetcon {
  const isInvalid =
    inventory !== undefined &&
    inventory !== null &&
    inventory.availabilityState !== 'unspecified' &&
    inventory.availabilityState !== 'specified';

  const status: GeneratedMetcon['status'] = isInvalid
    ? 'inventory_invalid'
    : 'inventory_unspecified';

  return {
    id: 'unconfigured_metcon_initial',
    title: isInvalid ? 'Inventario non valido' : 'Inventario non configurato',
    type: 'amrap',
    durationMin: 0,
    timeCapSec: 0,
    cardioMovements: [],
    cardioMovement: undefined,
    functionalMovements: [],
    allMovements: [],
    instructions: '',
    status
  };
}

export const MetconGeneratorModal: React.FC<MetconGeneratorModalProps> = ({
  isOpen,
  onClose,
  onStartSession,
  onCustomize
}) => {
  const {
    routines,
    applyMetconToRoutine,
    startMetconWorkout,
    variants,
    metconInventory,
    playedVolleyballFriday
  } = useWorkout();
  const titleId = useId();

  // Generator filter settings
  const [durationFilter, setDurationFilter] = useState<number | 'random'>('random');
  const [customDurationInput, setCustomDurationInput] = useState<string>('');
  const [customDurationError, setCustomDurationError] = useState<string | null>(null);
  const [functionalCountFilter, setFunctionalCountFilter] = useState<2 | 3 | 'random'>('random');
  const [typeFilter, setTypeFilter] = useState<'amrap' | 'for_time' | 'emom' | 'random'>('random');
  const [bodyweightOnlyFilter, setBodyweightOnlyFilter] = useState(false);
  const [generationOptions, setGenerationOptions] = useState<MetconGenerationUiOptions>(() =>
    createDefaultMetconUiOptions()
  );
  const [showFilters, setShowFilters] = useState(false);

  const isInventorySpecified =
    metconInventory !== undefined &&
    metconInventory !== null &&
    metconInventory.availabilityState === 'specified';

  const proposalRevisionCounterRef = useRef(0);
  const requestSeqRef = useRef(0);
  const isMountedRef = useRef(true);

  const buildSnapshotFromUi = (params: {
    generationOptions: MetconGenerationUiOptions;
    durationFilter: number | 'random';
    functionalCountFilter: 2 | 3 | 'random';
    typeFilter: 'amrap' | 'for_time' | 'emom' | 'random';
    bodyweightOnlyFilter: boolean;
  }): MetconGenerationOptionsSnapshot =>
    createMetconGenerationOptionsSnapshot({
      profileId: params.generationOptions.profileId,
      intensity: params.generationOptions.intensity,
      userLevel: params.generationOptions.userLevel,
      durationFilter: params.durationFilter,
      functionalCountFilter: params.functionalCountFilter,
      typeFilter: params.typeFilter,
      bodyweightOnlyFilter: params.bodyweightOnlyFilter
    });

  // Currently generated Metcon + atomic snapshot/diagnostics/revision (R4: no automatic generation on mount when inventory is not specified)
  const [proposalState, setProposalState] = useState<GeneratorProposalState>(() => {
    if (isInventorySpecified) {
      const initialSnapshot = buildSnapshotFromUi({
        generationOptions,
        durationFilter,
        functionalCountFilter,
        typeFilter,
        bodyweightOnlyFilter
      });
      const generated = buildStandaloneGenerationFromSnapshot({
        snapshot: initialSnapshot,
        inventory: metconInventory,
        playedVolleyballFriday,
        variants
      });
      if (isIntervalGeneratedMetcon(generated)) {
        return {
          metcon: {
            ...createInitialUnconfiguredMetcon(metconInventory),
            status: 'invalid_options',
            title: 'Formato INTERVAL non supportato in questa vista',
            instructions:
              'La vista generatore corrente gestisce solo formati legacy (AMRAP, For Time, EMOM).',
            error:
              'Formato INTERVAL non ancora supportato nella UI o persistenza routine.'
          },
          diagnostics: null,
          optionsSnapshot: null,
          revision: null
        };
      }
      if (generated.status === 'complete') {
        proposalRevisionCounterRef.current = 1;
        return {
          metcon: generated,
          diagnostics: extractMetconUiDiagnostics(generated),
          optionsSnapshot: initialSnapshot,
          revision: 1
        };
      }
      return {
        metcon: generated,
        diagnostics: null,
        optionsSnapshot: null,
        revision: null
      };
    }
    return {
      metcon: createInitialUnconfiguredMetcon(metconInventory),
      diagnostics: null,
      optionsSnapshot: null,
      revision: null
    };
  });
  const [generationErrorStatus, setGenerationErrorStatus] =
    useState<MetconGeneratorStatus | null>(null);

  const latestInputsRef = useRef({
    variants,
    metconInventory,
    playedVolleyballFriday,
    durationFilter,
    customDurationError,
    functionalCountFilter,
    typeFilter,
    bodyweightOnlyFilter,
    generationOptions
  });
  latestInputsRef.current = {
    variants,
    metconInventory,
    playedVolleyballFriday,
    durationFilter,
    customDurationError,
    functionalCountFilter,
    typeFilter,
    bodyweightOnlyFilter,
    generationOptions
  };

  const prevInventoryRef = useRef(metconInventory);
  const prevPlayedVolleyballRef = useRef(playedVolleyballFriday);
  const [isRolling, setIsRolling] = useState(false);
  const isRollingRef = useRef(false);
  const [selectedRoutineId, setSelectedRoutineId] = useState<string>(
    () => routines.find(r => !r.isRestDay)?.id || routines[0]?.id || ''
  );
  const [appliedSuccess, setAppliedSuccess] = useState<string | null>(null);
  const [showInventoryModal, setShowInventoryModal] = useState(false);

  const rollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const successTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cancelPendingRoll = () => {
    if (rollTimerRef.current) {
      clearTimeout(rollTimerRef.current);
      rollTimerRef.current = null;
    }
  };

  const clearTimers = () => {
    cancelPendingRoll();
    if (successTimerRef.current) {
      clearTimeout(successTimerRef.current);
      successTimerRef.current = null;
    }
  };

  const proposalStatusRef = useRef(proposalState.metcon.status);
  proposalStatusRef.current = proposalState.metcon.status;

  const commitGenerationResult = (params: {
    generated: AnyGeneratedMetcon;
    snapshot: MetconGenerationOptionsSnapshot;
    requestId: number;
  }) => {
    if (!isMountedRef.current || params.requestId !== requestSeqRef.current) {
      return;
    }

    if (isIntervalGeneratedMetcon(params.generated)) {
      const hadValidProposal = proposalStatusRef.current === 'complete';
      if (hadValidProposal) {
        setGenerationErrorStatus('invalid_options');
        return;
      }
      proposalStatusRef.current = 'invalid_options';
      setProposalState({
        metcon: {
          ...createInitialUnconfiguredMetcon(metconInventory),
          status: 'invalid_options',
          title: 'Formato INTERVAL non supportato in questa vista',
          instructions:
            'La vista generatore corrente gestisce solo formati legacy (AMRAP, For Time, EMOM).',
          error:
            'Formato INTERVAL non ancora supportato nella UI o persistenza routine.'
        },
        diagnostics: null,
        optionsSnapshot: null,
        revision: null
      });
      setGenerationErrorStatus(null);
      return;
    }

    if (params.generated.status === 'complete') {
      const nextRevision = proposalRevisionCounterRef.current + 1;
      proposalRevisionCounterRef.current = nextRevision;
      const nextDiagnostics = extractMetconUiDiagnostics(params.generated);
      proposalStatusRef.current = 'complete';
      setProposalState({
        metcon: params.generated,
        diagnostics: nextDiagnostics,
        optionsSnapshot: params.snapshot,
        revision: nextRevision
      });
      setGenerationErrorStatus(null);
      return;
    }

    const hadValidProposal = proposalStatusRef.current === 'complete';
    if (hadValidProposal) {
      setGenerationErrorStatus(params.generated.status);
      return;
    }

    proposalStatusRef.current = params.generated.status;
    setProposalState({
      metcon: params.generated,
      diagnostics: null,
      optionsSnapshot: null,
      revision: null
    });
    setGenerationErrorStatus(null);
  };

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      isRollingRef.current = false;
      requestSeqRef.current += 1;
      clearTimers();
    };
  }, []);

  useEffect(() => {
    if (!isOpen) {
      requestSeqRef.current += 1;
      clearTimers();
      isRollingRef.current = false;
      setIsRolling(false);
      setAppliedSuccess(null);
      setShowInventoryModal(false);
    }
  }, [isOpen]);

  useEffect(() => {
    if (
      prevInventoryRef.current !== metconInventory ||
      prevPlayedVolleyballRef.current !== playedVolleyballFriday
    ) {
      prevInventoryRef.current = metconInventory;
      prevPlayedVolleyballRef.current = playedVolleyballFriday;

      cancelPendingRoll();
      const requestId = ++requestSeqRef.current;
      isRollingRef.current = false;
      setIsRolling(false);

      if (metconInventory?.availabilityState === 'specified') {
        const latest = latestInputsRef.current;
        const snapshot = buildSnapshotFromUi({
          generationOptions: latest.generationOptions,
          durationFilter: latest.durationFilter,
          functionalCountFilter: latest.functionalCountFilter,
          typeFilter: latest.typeFilter,
          bodyweightOnlyFilter: latest.bodyweightOnlyFilter
        });
        const generated = buildStandaloneGenerationFromSnapshot({
          snapshot,
          inventory: metconInventory,
          playedVolleyballFriday,
          variants: latest.variants
        });
        commitGenerationResult({ generated, snapshot, requestId });
      } else {
        const unconfigured = createInitialUnconfiguredMetcon(metconInventory);
        proposalStatusRef.current = unconfigured.status;
        setProposalState({
          metcon: unconfigured,
          diagnostics: null,
          optionsSnapshot: null,
          revision: null
        });
        setGenerationErrorStatus(null);
      }
      setAppliedSuccess(null);
    }
  }, [metconInventory, playedVolleyballFriday]);

  const effectiveSelectedRoutineId = routines.some(r => r.id === selectedRoutineId)
    ? selectedRoutineId
    : routines.find(r => !r.isRestDay)?.id || routines[0]?.id || '';

  const handleRollNew = (overrideBodyweight?: boolean) => {
    if (latestInputsRef.current.customDurationError !== null) {
      return;
    }
    cancelPendingRoll();
    const requestId = ++requestSeqRef.current;
    isRollingRef.current = true;
    setIsRolling(true);

    rollTimerRef.current = setTimeout(() => {
      rollTimerRef.current = null;
      if (!isMountedRef.current || requestId !== requestSeqRef.current) {
        return;
      }

      const latest = latestInputsRef.current;
      const effectiveBodyweight =
        overrideBodyweight !== undefined
          ? overrideBodyweight
          : latest.bodyweightOnlyFilter;
      const snapshot = buildSnapshotFromUi({
        generationOptions: latest.generationOptions,
        durationFilter: latest.durationFilter,
        functionalCountFilter: latest.functionalCountFilter,
        typeFilter: latest.typeFilter,
        bodyweightOnlyFilter: effectiveBodyweight
      });
      const generated = buildStandaloneGenerationFromSnapshot({
        snapshot,
        inventory: latest.metconInventory,
        playedVolleyballFriday: latest.playedVolleyballFriday,
        variants: latest.variants
      });

      commitGenerationResult({ generated, snapshot, requestId });
      if (isMountedRef.current && requestId === requestSeqRef.current) {
        isRollingRef.current = false;
        setIsRolling(false);
        setAppliedSuccess(null);
      }
    }, 120);
  };

  const currentMetcon = proposalState.metcon;
  const isComplete = currentMetcon.status === 'complete';
  const generationFeedback = !isComplete
    ? formatMetconGenerationFeedback(currentMetcon.status)
    : null;
  const nonDestructiveErrorFeedback =
    isComplete && generationErrorStatus
      ? formatMetconGenerationFeedback(generationErrorStatus)
      : null;

  const currentOptionsSnapshot = buildSnapshotFromUi({
    generationOptions,
    durationFilter,
    functionalCountFilter,
    typeFilter,
    bodyweightOnlyFilter
  });
  const hasStaleGenerationOptions = Boolean(
    isComplete &&
      !isRolling &&
      proposalState.optionsSnapshot !== null &&
      !areMetconGenerationOptionsSnapshotsEqual(
        proposalState.optionsSnapshot,
        currentOptionsSnapshot
      )
  );
  const generatorDiagnostics = isRolling ? null : proposalState.diagnostics;

  const isProposalActionDisabled = !isComplete || isRolling;
  const durationUiOptions = getContextualDurationQuickOptions(typeFilter);

  const handleSelectQuickDuration = (optId: number | 'random') => {
    setDurationFilter(optId);
    setCustomDurationInput(optId === 'random' ? '' : String(optId));
    setCustomDurationError(null);
  };

  const handleCustomDurationChange = (rawValue: string) => {
    setCustomDurationInput(rawValue);
    const parsed = parseCustomDurationMinutesInput(rawValue);
    if (parsed.ok) {
      setDurationFilter(parsed.value);
      setCustomDurationError(null);
    } else {
      setCustomDurationError(parsed.error);
    }
  };

  const handleApplyToRoutine = () => {
    if (!isComplete || isRolling || isRollingRef.current || !effectiveSelectedRoutineId) return;
    const targetRoutine = routines.find(r => r.id === effectiveSelectedRoutineId);
    if (!targetRoutine) return;

    const metconConfig = toMetconConfig(currentMetcon, variants);
    applyMetconToRoutine(effectiveSelectedRoutineId, metconConfig);

    if (successTimerRef.current) {
      clearTimeout(successTimerRef.current);
      successTimerRef.current = null;
    }
    setAppliedSuccess(`Assegnato a: ${targetRoutine.dayLabel} (${targetRoutine.title})`);
    successTimerRef.current = setTimeout(() => {
      successTimerRef.current = null;
      if (isMountedRef.current) {
        setAppliedSuccess(null);
      }
    }, 3500);
  };

  const handleStartImmediately = () => {
    if (!isComplete || isRolling || isRollingRef.current) return;
    const metconLog = toMetconResultLog(currentMetcon, variants);
    startMetconWorkout(metconLog, `Metcon Generato • ${currentMetcon.title}`);
    onClose();
    if (onStartSession) {
      onStartSession();
    }
  };

  const handleOpenCustomize = () => {
    if (
      !isComplete ||
      isRolling ||
      isRollingRef.current ||
      !onCustomize ||
      !proposalState.optionsSnapshot
    ) {
      return;
    }
    const metconLog = toMetconResultLog(currentMetcon, variants);
    const payload: MetconGeneratorCustomizePayload = {
      metconLog,
      diagnostics: proposalState.diagnostics,
      generationOptionsSnapshot: proposalState.optionsSnapshot,
      currentGenerationOptions: currentOptionsSnapshot
    };
    onCustomize(metconLog, payload);
  };

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={onClose}
      role="dialog"
      ariaLabelledBy={titleId}
      size="md"
      placement="center"
      panelClassName="bg-zinc-950 border border-zinc-800 rounded-3xl w-full max-h-[90dvh] flex flex-col shadow-2xl overflow-hidden modal-panel-enter"
    >
        {/* Header */}
        <div className="p-3.5 sm:p-4 border-b border-zinc-800/80 bg-zinc-900/90 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-2xl bg-orange-500/20 text-orange-400 flex items-center justify-center border border-orange-500/30 shrink-0">
              <Flame className="w-5 h-5 fill-current" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-[10px] font-black uppercase tracking-wider text-orange-400">
                  Generatore Metcon
                </span>
                <span className="px-1.5 py-0.2 text-[9px] font-black rounded bg-orange-500/15 text-orange-300 border border-orange-500/25">
                  DURATA LIBERA
                </span>
              </div>
              <h2 id={titleId} className="text-sm sm:text-base font-bold text-white truncate">
                Cardio & Funzionale
              </h2>
            </div>
          </div>

          <ModalCloseButton onClick={onClose} ariaLabel="Chiudi finestra" />
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto overflow-x-hidden p-3 sm:p-3.5 space-y-3">
          {/* Quick Roll / Generate Bar */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => handleRollNew()}
              disabled={isRolling || customDurationError !== null}
              className="flex-1 min-w-0 py-2.5 px-3 bg-gradient-to-r from-orange-500 to-amber-500 hover:from-orange-400 hover:to-amber-400 active:scale-98 text-zinc-950 font-black text-xs uppercase tracking-wider rounded-xl shadow-md shadow-orange-500/20 flex items-center justify-center gap-1.5 transition-all truncate disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Dices className={`w-4 h-4 shrink-0 ${isRolling ? 'animate-spin' : ''}`} />
              <span className="truncate">Genera Nuovo Metcon</span>
            </button>

            <button
              type="button"
              onClick={() => setShowFilters(!showFilters)}
              className={`p-2.5 rounded-xl border transition-all flex items-center gap-1 text-xs font-bold shrink-0 ${
                showFilters || bodyweightOnlyFilter || hasCustomMetconUiOptions(generationOptions)
                  ? 'bg-zinc-800 text-orange-300 border-orange-500/40'
                  : 'bg-zinc-900 text-zinc-400 border-zinc-800 hover:text-white'
              }`}
              title="Filtri & Opzioni di generazione"
            >
              <Sliders className="w-3.5 h-3.5" />
              <span className="text-[11px]">Filtri</span>
              {(bodyweightOnlyFilter || hasCustomMetconUiOptions(generationOptions)) && (
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
              )}
              {showFilters ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
            </button>
          </div>

          {/* Collapsible Filters / Options Section */}
          {showFilters && (
            <div className="bg-zinc-900/90 p-3 rounded-2xl border border-zinc-800 space-y-2.5 animate-in fade-in duration-150">
              <div className="text-[11px] font-bold text-zinc-300 flex items-center justify-between">
                <span className="flex items-center gap-1.5">
                  <Sliders className="w-3.5 h-3.5 text-orange-400" />
                  Parametri di Generazione
                </span>
                <span className="text-[10px] text-zinc-400">Max 6 movimenti</span>
              </div>

              {/* Duration Filter (OD-R5-01: contextual quick chips + custom input) */}
              <div className="space-y-1.5">
                <label
                  htmlFor="metcon-custom-duration-input"
                  className="block text-[10px] text-zinc-300 font-semibold"
                >
                  {durationUiOptions.label}
                </label>
                <div className="flex gap-1.5 overflow-x-auto pb-1 scrollbar-none">
                  {durationUiOptions.allowRandom && (
                    <button
                      key="random"
                      type="button"
                      onClick={() => handleSelectQuickDuration('random')}
                      className={`min-h-[36px] px-2.5 py-1 rounded-lg text-xs font-bold shrink-0 border transition-all ${
                        durationFilter === 'random' && customDurationError === null
                          ? 'bg-orange-500 text-zinc-950 border-orange-400'
                          : 'bg-zinc-800 text-zinc-400 border-zinc-700/60 hover:text-white'
                      }`}
                    >
                      🎲 Qualsiasi
                    </button>
                  )}
                  {durationUiOptions.quickValuesMin.map(mins => (
                    <button
                      key={mins}
                      type="button"
                      onClick={() => handleSelectQuickDuration(mins)}
                      className={`min-h-[36px] px-2.5 py-1 rounded-lg text-xs font-bold shrink-0 border transition-all ${
                        durationFilter === mins && customDurationError === null
                          ? 'bg-orange-500 text-zinc-950 border-orange-400'
                          : 'bg-zinc-800 text-zinc-400 border-zinc-700/60 hover:text-white'
                      }`}
                    >
                      {`${mins}'`}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-2">
                  <input
                    id="metcon-custom-duration-input"
                    type="text"
                    inputMode="decimal"
                    value={customDurationInput}
                    onChange={e => handleCustomDurationChange(e.target.value)}
                    placeholder={durationUiOptions.customPlaceholder}
                    aria-invalid={customDurationError !== null}
                    aria-describedby={
                      customDurationError
                        ? 'metcon-custom-duration-error'
                        : 'metcon-custom-duration-hint'
                    }
                    className={`w-full min-h-[40px] px-3 py-1.5 rounded-lg bg-zinc-950 border text-xs font-mono text-white placeholder:text-zinc-500 focus:outline-none transition-colors ${
                      customDurationError
                        ? 'border-red-500/80 focus:border-red-400'
                        : 'border-zinc-700/80 focus:border-orange-500/70'
                    }`}
                  />
                  <span className="text-[11px] font-bold text-zinc-400 shrink-0">min</span>
                </div>
                {customDurationError ? (
                  <p
                    id="metcon-custom-duration-error"
                    role="alert"
                    className="text-[10px] text-red-400 font-medium"
                  >
                    {customDurationError}
                  </p>
                ) : (
                  <p
                    id="metcon-custom-duration-hint"
                    className="text-[10px] text-zinc-400 leading-snug"
                  >
                    {durationUiOptions.helperText}
                  </p>
                )}
              </div>

              {/* Functional count & type */}
              <div className="grid grid-cols-2 gap-2 pt-2 border-t border-zinc-800">
                <div>
                  <label className="block text-[10px] text-zinc-400 font-semibold mb-1">
                    Esercizi Funzionali:
                  </label>
                  <div className="flex gap-1">
                    {([
                      { id: 'random', label: '🎲 Auto' },
                      { id: 2, label: '2 Ex' },
                      { id: 3, label: '3 Ex' }
                    ] as const).map(opt => (
                      <button
                        key={String(opt.id)}
                        type="button"
                        onClick={() => setFunctionalCountFilter(opt.id)}
                        className={`flex-1 py-1 text-[11px] font-bold rounded-lg border transition-all text-center ${
                          functionalCountFilter === opt.id
                            ? 'bg-orange-500/20 text-orange-300 border-orange-500/40'
                            : 'bg-zinc-800 text-zinc-400 border-zinc-700/60 hover:text-white'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-[10px] text-zinc-400 font-semibold mb-1">
                    Tipologia:
                  </label>
                  <div className="flex gap-1">
                    {([
                      { id: 'random', label: '🎲 Tutti' },
                      { id: 'amrap', label: 'AMRAP' },
                      { id: 'for_time', label: 'For Time' },
                      { id: 'emom', label: 'EMOM' }
                    ] as const).map(opt => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setTypeFilter(opt.id)}
                        className={`flex-1 py-1 text-[10px] font-bold rounded-lg border transition-all text-center truncate ${
                          typeFilter === opt.id
                            ? 'bg-orange-500/20 text-orange-300 border-orange-500/40'
                            : 'bg-zinc-800 text-zinc-400 border-zinc-700/60 hover:text-white'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Equipment / Bodyweight Filter */}
              <div className="pt-2 border-t border-zinc-800">
                <label className="block text-[10px] text-zinc-400 font-semibold mb-1">
                  Attrezzatura:
                </label>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    disabled={isRolling}
                    onClick={() => {
                      setBodyweightOnlyFilter(false);
                      handleRollNew(false);
                    }}
                    className={`py-1.5 px-2 text-[11px] font-bold rounded-lg border transition-all text-center disabled:opacity-50 disabled:cursor-not-allowed ${
                      !bodyweightOnlyFilter
                        ? 'bg-orange-500/20 text-orange-300 border-orange-500/40'
                        : 'bg-zinc-800 text-zinc-400 border-zinc-700/60 hover:text-white'
                    }`}
                  >
                    Qualsiasi (Pesi + Ergometri)
                  </button>
                  <button
                    type="button"
                    disabled={isRolling}
                    onClick={() => {
                      setBodyweightOnlyFilter(true);
                      handleRollNew(true);
                    }}
                    className={`py-1.5 px-2 text-[11px] font-bold rounded-lg border transition-all text-center disabled:opacity-50 disabled:cursor-not-allowed ${
                      bodyweightOnlyFilter
                        ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/50'
                        : 'bg-zinc-800 text-zinc-400 border-zinc-700/60 hover:text-white'
                    }`}
                  >
                    Solo Corpo libero
                  </button>
                </div>
              </div>

              <div className="pt-2 border-t border-zinc-800">
                <MetconGenerationOptionsPanel
                  value={generationOptions}
                  onChange={setGenerationOptions}
                  modeContext="standalone"
                />
              </div>
            </div>
          )}

          {/* MAIN GENERATED METCON DISPLAY CARD */}
          <div className="bg-zinc-900 border border-orange-500/35 rounded-2xl p-3 sm:p-3.5 shadow-xl space-y-3 relative overflow-hidden">
            {/* Top Bar with Title and Type */}
            <div className="flex items-start justify-between gap-2 border-b border-zinc-800 pb-2.5">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 mb-1 flex-wrap">
                  <span className="px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider bg-orange-500/20 text-orange-400 border border-orange-500/30">
                    {currentMetcon.type === 'amrap' ? 'AMRAP' : currentMetcon.type === 'for_time' ? 'For Time' : 'EMOM'}
                  </span>
                  <span className="px-2 py-0.5 rounded-md text-[10px] font-mono font-bold bg-zinc-800 text-zinc-300 border border-zinc-700/60 flex items-center gap-1">
                    <Clock className="w-3 h-3 text-orange-400" />
                    {currentMetcon.type === 'emom'
                      ? `${currentMetcon.durationMin}' (${currentMetcon.timeCapSec}s)`
                      : currentMetcon.type === 'amrap'
                        ? `${currentMetcon.durationMin}' (${currentMetcon.timeCapSec}s finestra)`
                        : `${currentMetcon.durationMin}' (${currentMetcon.timeCapSec}s cap)`}
                  </span>
                  {currentMetcon.targetRounds && (
                    <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-zinc-800 text-zinc-300 border border-zinc-700/60">
                      {currentMetcon.type === 'emom'
                        ? (() => {
                            const isAllMovements =
                              currentMetcon.emomMode === 'all_movements';
                            const expectedIntervals = isAllMovements
                              ? currentMetcon.targetRounds
                              : currentMetcon.targetRounds *
                                currentMetcon.allMovements.length;
                            const totalIntervals =
                              typeof currentMetcon.emomTotalIntervals === 'number' &&
                              currentMetcon.emomTotalIntervals === expectedIntervals
                                ? currentMetcon.emomTotalIntervals
                                : expectedIntervals;
                            return isAllMovements
                              ? `${totalIntervals} intervalli`
                              : `${currentMetcon.targetRounds} Rotazioni · ${totalIntervals} intervalli`;
                          })()
                        : `${currentMetcon.targetRounds} Giri`}
                    </span>
                  )}
                  {currentMetcon.type === 'emom' && (
                    <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-orange-500/15 text-orange-300 border border-orange-500/30">
                      {currentMetcon.emomMode === 'all_movements'
                        ? 'All Movements'
                        : 'Alternating Station'}
                    </span>
                  )}
                </div>

                <h3 className="text-base font-black text-white leading-tight">
                  {isComplete ? currentMetcon.title : 'Circuito non generabile'}
                </h3>
              </div>

              {/* Reroll Button in card header */}
              <button
                type="button"
                onClick={() => handleRollNew()}
                disabled={isRolling}
                className="p-2 bg-zinc-800 hover:bg-zinc-700 active:scale-95 text-orange-400 rounded-xl border border-zinc-700 transition-all shrink-0"
                title="Rigenera Metcon"
                aria-label="Rigenera Metcon"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isRolling ? 'animate-spin text-orange-300' : ''}`} />
              </button>
            </div>

            {!isComplete && generationFeedback ? (
              <div
                data-feedback-tone={generationFeedback.tone}
                className={`p-4 rounded-xl space-y-2.5 text-center my-2 border ${
                  generationFeedback.tone === 'error'
                    ? 'bg-red-500/10 border-red-500/35'
                    : 'bg-amber-500/10 border-amber-500/30'
                }`}
              >
                <div
                  role={generationFeedback.tone === 'error' ? 'alert' : 'status'}
                  className="space-y-2"
                >
                  <div
                    className={`flex items-center justify-center gap-1.5 font-bold text-xs uppercase tracking-wider ${
                      generationFeedback.tone === 'error' ? 'text-red-400' : 'text-amber-400'
                    }`}
                  >
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>{generationFeedback.title}</span>
                  </div>
                  <p className="text-xs text-zinc-200 leading-relaxed">
                    {generationFeedback.message}
                  </p>
                </div>
                {generationFeedback.requiresInventoryConfiguration ? (
                  <button
                    type="button"
                    onClick={() => setShowInventoryModal(true)}
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-orange-500 hover:bg-orange-400 text-zinc-950 font-bold text-xs uppercase tracking-wider inline-flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <span>Configura inventario</span>
                  </button>
                ) : (
                  <p className="text-[11px] text-zinc-400">
                    Modifica i parametri nei filtri oppure verifica gli esercizi disponibili nel catalogo.
                  </p>
                )}
              </div>
            ) : (
              <>
                {nonDestructiveErrorFeedback && (
                  <div
                    role={nonDestructiveErrorFeedback.tone === 'error' ? 'alert' : 'note'}
                    data-testid="generator-generation-error"
                    data-feedback-tone={nonDestructiveErrorFeedback.tone}
                    className={`p-2.5 rounded-xl border text-xs space-y-1.5 ${
                      nonDestructiveErrorFeedback.tone === 'error'
                        ? 'bg-red-500/10 border-red-500/35 text-red-200'
                        : 'bg-amber-500/10 border-amber-500/30 text-amber-200'
                    }`}
                  >
                    <div className="flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <div className="space-y-0.5 min-w-0">
                        <div className="font-bold uppercase tracking-wider text-[11px]">
                          {nonDestructiveErrorFeedback.title}
                        </div>
                        <p className="leading-snug">{nonDestructiveErrorFeedback.message}</p>
                      </div>
                    </div>
                  </div>
                )}
                <MetconGenerationDiagnosticsBanner
                  diagnostics={generatorDiagnostics}
                  hasStaleGenerationOptions={hasStaleGenerationOptions}
                  proposalRevision={proposalState.revision}
                  testIdPrefix="generator"
                />
                {/* Sequence of Exercises - Balanced Row Layout (0..N Cardio + M Functional, max 6) */}
                {(() => {
                  const displayCardioMovements = resolveDisplayCardioMovements(currentMetcon);
                  const cardioCount = displayCardioMovements.length;
                  const functionalCount = currentMetcon.functionalMovements.length;
                  const countSummaryParts: string[] = [];
                  if (cardioCount > 0) {
                    countSummaryParts.push(`${cardioCount} Cardio`);
                  }
                  if (functionalCount > 0 || cardioCount === 0) {
                    countSummaryParts.push(`${functionalCount} Funzionali`);
                  }
                  return (
                    <div className="space-y-2">
                      <div className="text-[10px] font-black uppercase tracking-wider text-zinc-400 flex items-center justify-between">
                        <span>Sequenza Esercizi</span>
                        <span className="text-orange-400 font-mono">
                          {countSummaryParts.join(' + ')}
                        </span>
                      </div>

                      {/* CARDIO EXERCISES (0..N) */}
                      {displayCardioMovements.map((cardio, cardioIdx) => (
                        <div
                          key={cardio.variantId ?? `cardio-${cardioIdx}`}
                          className="p-2.5 sm:p-3 bg-gradient-to-r from-orange-950/35 via-zinc-950 to-zinc-950 border border-orange-500/35 rounded-xl flex items-center justify-between gap-2.5"
                        >
                          <div className="flex items-center gap-2.5 min-w-0 flex-1">
                            <div className="w-7 h-7 rounded-lg bg-orange-500/20 text-orange-400 font-black text-xs flex items-center justify-center shrink-0 border border-orange-500/40">
                              {cardioIdx + 1}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="text-xs sm:text-sm font-bold text-white leading-snug break-words">
                                {cardio.name}
                              </div>
                              {cardio.note && (
                                <p className="text-[10px] text-zinc-400 mt-0.5 leading-tight line-clamp-1">
                                  {cardio.note}
                                </p>
                              )}
                            </div>
                          </div>

                          <div className="shrink-0">
                            {(() => {
                              const unit = cardio.prescriptionUnit;
                              const isCal = unit === 'calorie';
                              const IconComp =
                                unit === 'calorie'
                                  ? Flame
                                  : unit === 'metri'
                                  ? Activity
                                  : unit === 'secondi'
                                  ? Clock
                                  : unit === 'ripetizioni'
                                  ? Repeat
                                  : Activity;
                              const badgeCls =
                                unit === 'calorie'
                                  ? 'bg-gradient-to-r from-orange-500 to-amber-500 text-zinc-950'
                                  : unit === 'metri' || unit === 'secondi' || unit === 'ripetizioni'
                                  ? 'bg-zinc-800 text-orange-300 border border-orange-500/30'
                                  : 'bg-zinc-800 text-zinc-300 border border-zinc-700';
                              return (
                                <span
                                  data-prescription-unit={unit ?? 'legacy'}
                                  className={`px-2.5 py-1 ${badgeCls} font-black font-mono text-xs rounded-lg shadow-sm flex items-center gap-1 whitespace-nowrap`}
                                >
                                  <IconComp className={`w-3.5 h-3.5 shrink-0 ${isCal ? 'fill-current' : ''}`} />
                                  {cardio.repsOrDist}
                                </span>
                              );
                            })()}
                          </div>
                        </div>
                      ))}

                      {/* FUNCTIONAL EXERCISES */}
                      {currentMetcon.functionalMovements.map((mov, idx) => (
                        <div
                          key={mov.variantId ?? `func-${idx}`}
                          className="p-2.5 sm:p-3 bg-zinc-950 border border-zinc-800 rounded-xl flex items-center justify-between gap-2.5 hover:border-zinc-700 transition-colors"
                        >
                          <div className="flex items-center gap-2.5 min-w-0 flex-1">
                            <div className="w-7 h-7 rounded-lg bg-zinc-800 text-zinc-300 font-black text-xs flex items-center justify-center shrink-0 border border-zinc-700/60">
                              {cardioCount + idx + 1}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="text-xs sm:text-sm font-bold text-white leading-snug break-words">
                                {mov.name}
                              </div>
                              {mov.note && (
                                <p className="text-[10px] text-zinc-400 mt-0.5 leading-tight line-clamp-1">
                                  {mov.note}
                                </p>
                              )}
                            </div>
                          </div>

                          <div className="shrink-0">
                            <span className="px-2.5 py-1 bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 font-mono font-bold text-xs rounded-lg whitespace-nowrap">
                              {mov.repsOrDist}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  );
                })()}

                {/* Strategy / Instructions */}
                <div className="p-2.5 bg-zinc-950/80 border border-zinc-800 rounded-xl">
                  <span className="text-[10px] font-bold text-orange-400 block mb-0.5">
                    💡 Strategia & Ritmo:
                  </span>
                  <p className="text-[11px] text-zinc-300 leading-snug">
                    {currentMetcon.instructions}
                  </p>
                </div>
              </>
            )}
          </div>

          {/* Success Banner if Assigned */}
          {appliedSuccess && (
            <div className="p-2.5 bg-emerald-500/15 border border-emerald-500/40 rounded-xl flex items-center gap-2 text-xs font-bold text-emerald-300 animate-in fade-in duration-150">
              <Check className="w-4 h-4 text-emerald-400 stroke-[3] shrink-0" />
              <span className="truncate">{appliedSuccess}</span>
            </div>
          )}

          {/* Assignment to a specific routine */}
          <div className="bg-zinc-900/90 p-3 rounded-2xl border border-zinc-800 space-y-1.5">
            <label className="text-[11px] font-bold text-zinc-300 flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-emerald-400" />
              <span>Assegna questo Metcon alla scheda:</span>
            </label>
            <div className="flex items-center gap-2">
              <select
                value={effectiveSelectedRoutineId}
                onChange={e => setSelectedRoutineId(e.target.value)}
                className="flex-1 min-w-0 w-full min-h-[44px] bg-zinc-950 border border-zinc-700/80 rounded-xl px-2.5 py-2 text-xs text-white truncate focus:outline-none focus:border-emerald-500"
              >
                {routines.map(r => (
                  <option key={r.id} value={r.id}>
                    {r.dayLabel} • {r.title}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={handleApplyToRoutine}
                disabled={isProposalActionDisabled}
                className={`min-h-[44px] py-2 px-3.5 ${
                  isProposalActionDisabled
                    ? 'bg-zinc-800 text-zinc-500 cursor-not-allowed opacity-50'
                    : 'bg-emerald-500 hover:bg-emerald-400 active:scale-95 text-zinc-950 shadow-md'
                } font-black text-xs rounded-xl flex items-center gap-1 transition-all shrink-0`}
              >
                <Check className="w-3.5 h-3.5 stroke-[3]" />
                <span>Salva</span>
              </button>
            </div>
          </div>
        </div>

        {/* Footer Actions - Compact & Centered */}
        <div className="p-3 sm:p-3.5 border-t border-zinc-800/80 bg-zinc-900/90 flex items-center gap-2 shrink-0">
          {onCustomize && (
            <button
              type="button"
              onClick={handleOpenCustomize}
              disabled={isProposalActionDisabled}
              className={`min-h-[44px] py-2.5 px-3 ${
                isProposalActionDisabled
                  ? 'bg-zinc-800/50 text-zinc-500 border-zinc-800 cursor-not-allowed opacity-50'
                  : 'bg-zinc-800 hover:bg-zinc-750 active:scale-98 text-zinc-200 border-zinc-700/80'
              } border rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors shrink-0`}
              title="Personalizza parametri o movimenti"
            >
              <Edit3 className="w-3.5 h-3.5 text-orange-400" />
              <span>Personalizza</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleStartImmediately}
            disabled={isProposalActionDisabled}
            className={`flex-1 min-w-0 min-h-[44px] py-2.5 px-3 ${
              isProposalActionDisabled
                ? 'bg-zinc-800 text-zinc-500 cursor-not-allowed opacity-50'
                : 'bg-gradient-to-r from-orange-500 to-amber-500 hover:from-orange-400 hover:to-amber-400 active:scale-98 text-zinc-950 shadow-lg shadow-orange-500/20'
            } font-black text-xs uppercase tracking-wider rounded-xl flex items-center justify-center gap-1.5 transition-all truncate`}
          >
            <Play className="w-4 h-4 fill-current shrink-0" />
            <span className="truncate">
              {isComplete ? `Avvia Metcon (${currentMetcon.durationMin}')` : 'Generazione Non Disponibile'}
            </span>
          </button>
        </div>

        <MetconInventoryModal
          isOpen={isOpen && showInventoryModal}
          onClose={() => setShowInventoryModal(false)}
        />
    </ModalShell>
  );
};
