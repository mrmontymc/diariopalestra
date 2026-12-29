import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useWorkout } from '../context/WorkoutContext';
import {
  MetconResultLog,
  MetconMovementItem,
  MetconGenerationMetadata,
  MetconEmomMode,
  WorkoutSessionLog
} from '../types/workout';
import {
  AnyGeneratedMetcon,
  generateRandomMetcon,
  isIntervalGeneratedMetcon
} from '../utils/metconGenerator';
import { analyzeMetconContext } from '../utils/metconContextAnalyzer';
import {
  formatMetconGenerationFeedback,
  type MetconGeneratorStatus
} from '../utils/metconFeedback';
import { normalizeMetconUserInventory } from '../utils/metconInventory';
import {
  areMetconGenerationOptionsSnapshotsEqual,
  createDefaultMetconUiOptions,
  createMetconGenerationOptionsSnapshot,
  extractMetconUiDiagnostics,
  type MetconGenerationOptionsSnapshot,
  type MetconGenerationUiOptions,
  type MetconUiDiagnosticsState
} from '../utils/metconUiOptions';
import {
  MetconGenerationDiagnosticsBanner,
  MetconGenerationOptionsPanel
} from './MetconGenerationOptionsPanel';
import { MetconInventoryModal } from './MetconInventoryModal';
import { classifyExerciseSemantics, isVariantArchived } from '../utils/exerciseSemantics';
import {
  buildMetconMovementSemanticSnapshot,
  buildUnresolvedMetconMovementSnapshot,
  classifyMetconMovementSemanticSnapshot
} from '../utils/metconSemanticSnapshot';
import {
  getEffectiveMetconTimeCapSec,
  resolveMetconCompletionRecord,
  resolveMetconElapsedSec,
  resolveMetconExecutionStatus
} from '../utils/calorieCalculator';
import {
  ALL_CROSSFIT_WODS,
  NAVY_SEAL_WORKOUTS,
  isBodyweightWod,
  toNavySealMetconResultLog
} from '../data/navySealWorkouts';
import { EditableNumberInput } from './EditableNumberInput';
import { METRIC_LIMITS } from '../utils/numericInputRules';
import {
  TABATA_CYCLE_SEC,
  TABATA_DEFAULT_ROUNDS,
  formatEmomDurationLabel,
  parsePrescribedSecondsValue,
  resolveEffectiveEmomMode,
  resolveTabataTimingForRuntime,
  syncMovementWeightInRepsText,
  tryComputeEmomTiming
} from '../utils/metconTiming';
import {
  buildIntervalExecutionPlan,
  createInitialIntervalExecutionState
} from '../utils/intervalEngine';
import { ModalCloseButton, ModalShell } from './ui/ModalShell';
import {
  Plus,
  Trash2,
  Flame,
  Dumbbell,
  Clock,
  Sparkles,
  Check,
  Zap,
  RotateCcw,
  Dices,
  Shield,
  AlertTriangle,
  AlertCircle
} from 'lucide-react';

interface MetconCustomizerModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentMetcon?: MetconResultLog;
  initialDiagnostics?: MetconUiDiagnosticsState | null;
  initialGenerationOptionsSnapshot?: MetconGenerationOptionsSnapshot | null;
  initialCurrentGenerationOptions?: MetconGenerationOptionsSnapshot | null;
  session?: WorkoutSessionLog;
  onApply: (metcon: MetconResultLog) => void;
}

function toComparableCustomizerSnapshot(
  source: Pick<MetconGenerationOptionsSnapshot, 'profileId' | 'intensity' | 'userLevel'>
): MetconGenerationOptionsSnapshot {
  return createMetconGenerationOptionsSnapshot({
    profileId: source.profileId,
    intensity: source.intensity,
    userLevel: source.userLevel
  });
}

function deriveInitialCustomizerGenOptions(
  currentOptions?: MetconGenerationOptionsSnapshot | null,
  snapshotOptions?: MetconGenerationOptionsSnapshot | null
): MetconGenerationUiOptions {
  const source = currentOptions ?? snapshotOptions;
  if (!source) {
    return createDefaultMetconUiOptions();
  }
  return {
    profileId: source.profileId,
    intensity: source.intensity,
    userLevel: source.userLevel
  };
}

function normalizeEffectivePositiveMetric(value: number | undefined): number | undefined {
  return typeof value === 'number' && value > 0 ? value : undefined;
}

export function hasStructuralMovementChange(
  prevMov: MetconMovementItem,
  nextMov: MetconMovementItem
): boolean {
  return (
    !Object.is(prevMov.name, nextMov.name) ||
    !Object.is(prevMov.repsOrDist, nextMov.repsOrDist) ||
    !Object.is(prevMov.durationSec, nextMov.durationSec) ||
    !Object.is(prevMov.weightKg, nextMov.weightKg) ||
    !Object.is(prevMov.caloriesKcal, nextMov.caloriesKcal) ||
    !Object.is(
      normalizeEffectivePositiveMetric(prevMov.distanceMeters),
      normalizeEffectivePositiveMetric(nextMov.distanceMeters)
    )
  );
}

function hasMetconExecutionEvidence(metcon?: MetconResultLog): boolean {
  if (!metcon) return false;
  if (metcon.executionStatus === 'started' || metcon.executionStatus === 'completed') {
    return true;
  }
  if (
    typeof metcon.roundsCompleted === 'number' &&
    Number.isFinite(metcon.roundsCompleted) &&
    metcon.roundsCompleted > 0
  ) {
    return true;
  }
  if (
    typeof metcon.partialReps === 'number' &&
    Number.isFinite(metcon.partialReps) &&
    metcon.partialReps > 0
  ) {
    return true;
  }
  if (
    typeof metcon.elapsedTimeSec === 'number' &&
    Number.isFinite(metcon.elapsedTimeSec) &&
    metcon.elapsedTimeSec > 0
  ) {
    return true;
  }
  if (metcon.finishedBeforeCap === true) {
    return true;
  }
  if (
    typeof metcon.activeTimerStartedAt === 'number' &&
    Number.isFinite(metcon.activeTimerStartedAt) &&
    metcon.activeTimerStartedAt > 0
  ) {
    return true;
  }
  return false;
}

export const MetconCustomizerModal: React.FC<MetconCustomizerModalProps> = ({
  isOpen,
  onClose,
  currentMetcon,
  initialDiagnostics,
  initialGenerationOptionsSnapshot,
  initialCurrentGenerationOptions,
  session,
  onApply
}) => {
  const { variants, metconInventory, playedVolleyballFriday } = useWorkout();
  const titleId = useId();
  const wasOpenRef = useRef(false);
  const hasInitialProposalContext =
    initialDiagnostics != null || initialGenerationOptionsSnapshot != null;
  const proposalRevisionCounterRef = useRef(hasInitialProposalContext ? 1 : 0);
  const [generatorFeedbackStatus, setGeneratorFeedbackStatus] =
    useState<MetconGeneratorStatus | null>(null);
  const [executionProtectionAlert, setExecutionProtectionAlert] = useState<string | null>(null);
  const [metconGenOptions, setMetconGenOptions] = useState<MetconGenerationUiOptions>(() =>
    deriveInitialCustomizerGenOptions(
      initialCurrentGenerationOptions,
      initialGenerationOptionsSnapshot
    )
  );
  const [metconUiDiagnostics, setMetconUiDiagnostics] =
    useState<MetconUiDiagnosticsState | null>(() => initialDiagnostics ?? null);
  const [proposalOptionsSnapshot, setProposalOptionsSnapshot] =
    useState<MetconGenerationOptionsSnapshot | null>(
      () => initialGenerationOptionsSnapshot ?? null
    );
  const [proposalRevision, setProposalRevision] = useState<number | null>(() =>
    hasInitialProposalContext ? 1 : null
  );
  const prevMetconInventoryRef = useRef(metconInventory);
  const [showInventoryModal, setShowInventoryModal] = useState(false);

  const invalidateMetconDiagnostics = () => {
    setMetconUiDiagnostics(prev => (prev === null ? prev : null));
    setProposalOptionsSnapshot(prev => (prev === null ? prev : null));
    setProposalRevision(prev => (prev === null ? prev : null));
  };

  const generatorFeedback = generatorFeedbackStatus
    ? formatMetconGenerationFeedback(generatorFeedbackStatus)
    : null;

  const DEFAULT_CUSTOMIZER_INSTRUCTIONS =
    'Gestisci il ritmo in modo progressivo e sostenibile, mantenendo una qualità esecutiva costante.';
  const DEFAULT_CUSTOMIZER_MOVEMENTS: MetconMovementItem[] = [
    {
      variantId: 'thruster_bilanciere',
      name: 'Thruster con bilanciere',
      repsOrDist: '10 ripetizioni',
      weightKg: 30
    },
    {
      variantId: 'air_bike',
      name: 'Air bike (Echo / Assault Bike)',
      repsOrDist: '12 calorie',
      caloriesKcal: 12
    },
    {
      variantId: 'pallof_press',
      name: 'Pallof press ai cavi / elastico',
      repsOrDist: '10 per lato',
      weightKg: 15
    },
    {
      variantId: 'burpees_over_bar',
      name: 'Burpees over the bar / manubrio',
      repsOrDist: '8 ripetizioni'
    }
  ];

  const buildDefaultCustomizerMovements = (): MetconMovementItem[] =>
    DEFAULT_CUSTOMIZER_MOVEMENTS.map(m => ({
      ...m,
      semanticSnapshot: buildMetconMovementSemanticSnapshot({
        variantId: m.variantId,
        name: m.name,
        variants
      })
    }));

  const deriveInitialTabataRounds = (mc?: MetconResultLog): number => {
    if (!mc || mc.type !== 'tabata') return TABATA_DEFAULT_ROUNDS;
    if (mc.targetRounds !== undefined) return mc.targetRounds;
    if (mc.timeCapSec && mc.timeCapSec > 0) {
      return Math.max(1, Math.ceil(mc.timeCapSec / TABATA_CYCLE_SEC));
    }
    return TABATA_DEFAULT_ROUNDS;
  };

  const [title, setTitle] = useState(currentMetcon?.title || "AMRAP 10' Funzionale");
  const [type, setType] = useState<MetconResultLog['type']>(
    currentMetcon?.type || 'amrap'
  );
  const [timeCapMin, setTimeCapMin] = useState(
    currentMetcon?.timeCapSec && currentMetcon.timeCapSec > 0
      ? Math.max(1, Math.round(currentMetcon.timeCapSec / 60))
      : currentMetcon?.type === 'amrap'
      ? 8
      : 10
  );
  const [hasForTimeCap, setHasForTimeCap] = useState(
    Boolean(
      currentMetcon?.type === 'for_time' &&
        currentMetcon.timeCapSec &&
        currentMetcon.timeCapSec > 0
    )
  );
  const [targetRounds, setTargetRounds] = useState(currentMetcon?.targetRounds || 3);
  const [tabataRounds, setTabataRounds] = useState(() => deriveInitialTabataRounds(currentMetcon));
  const [roundsCapRefRounds, setRoundsCapRefRounds] = useState(
    currentMetcon?.type === 'rounds_cap' && currentMetcon.targetRounds
      ? currentMetcon.targetRounds
      : 0
  );
  const [emomIntervalSec, setEmomIntervalSec] = useState<number | undefined>(
    currentMetcon?.type === 'emom' ? currentMetcon.emomIntervalSec : undefined
  );
  const [emomMode, setEmomMode] = useState<MetconEmomMode | undefined>(
    currentMetcon?.type === 'emom' ? currentMetcon.emomMode : undefined
  );
  const [instructions, setInstructions] = useState(
    currentMetcon ? currentMetcon.instructions || '' : DEFAULT_CUSTOMIZER_INSTRUCTIONS
  );

  const [movements, setMovements] = useState<MetconMovementItem[]>(() => {
    if (currentMetcon?.movements && currentMetcon.movements.length > 0) {
      return currentMetcon.movements.map(m => ({ ...m }));
    }
    return buildDefaultCustomizerMovements();
  });
  const [generationMetadata, setGenerationMetadata] = useState<MetconGenerationMetadata | undefined>(
    () =>
      currentMetcon?.generationMetadata
        ? { ...currentMetcon.generationMetadata }
        : undefined
  );

  useEffect(() => {
    if (!isOpen) {
      setGeneratorFeedbackStatus(null);
      setExecutionProtectionAlert(null);
      setShowInventoryModal(false);
      setMetconGenOptions(createDefaultMetconUiOptions());
      setMetconUiDiagnostics(null);
      setProposalOptionsSnapshot(null);
      setProposalRevision(null);
    }
    if (isOpen && !wasOpenRef.current) {
      setGeneratorFeedbackStatus(null);
      setExecutionProtectionAlert(null);
      setMetconGenOptions(
        deriveInitialCustomizerGenOptions(
          initialCurrentGenerationOptions,
          initialGenerationOptionsSnapshot
        )
      );
      setMetconUiDiagnostics(initialDiagnostics ?? null);
      setProposalOptionsSnapshot(initialGenerationOptionsSnapshot ?? null);
      if (initialDiagnostics != null || initialGenerationOptionsSnapshot != null) {
        const nextRevision = proposalRevisionCounterRef.current + 1;
        proposalRevisionCounterRef.current = nextRevision;
        setProposalRevision(nextRevision);
      } else {
        setProposalRevision(null);
      }
      if (currentMetcon) {
        setTitle(currentMetcon.title || "AMRAP 10' Funzionale");
        setType(currentMetcon.type || 'amrap');
        setTimeCapMin(
          currentMetcon.timeCapSec && currentMetcon.timeCapSec > 0
            ? Math.max(1, Math.round(currentMetcon.timeCapSec / 60))
            : currentMetcon.type === 'amrap'
            ? 8
            : 10
        );
        setHasForTimeCap(
          Boolean(
            currentMetcon.type === 'for_time' &&
              currentMetcon.timeCapSec &&
              currentMetcon.timeCapSec > 0
          )
        );
        setTargetRounds(currentMetcon.targetRounds || 3);
        setTabataRounds(deriveInitialTabataRounds(currentMetcon));
        setRoundsCapRefRounds(
          currentMetcon.type === 'rounds_cap' && currentMetcon.targetRounds
            ? currentMetcon.targetRounds
            : 0
        );
        setEmomIntervalSec(
          currentMetcon.type === 'emom' ? currentMetcon.emomIntervalSec : undefined
        );
        setEmomMode(currentMetcon.type === 'emom' ? currentMetcon.emomMode : undefined);
        setInstructions(currentMetcon.instructions || '');
        if (currentMetcon.movements && currentMetcon.movements.length > 0) {
          setMovements(currentMetcon.movements.map(m => ({ ...m })));
        } else {
          setMovements(buildDefaultCustomizerMovements());
        }
        setGenerationMetadata(
          currentMetcon.generationMetadata
            ? { ...currentMetcon.generationMetadata }
            : undefined
        );
      } else {
        setTitle("AMRAP 10' Funzionale");
        setType('amrap');
        setTimeCapMin(10);
        setHasForTimeCap(false);
        setTargetRounds(3);
        setTabataRounds(TABATA_DEFAULT_ROUNDS);
        setRoundsCapRefRounds(0);
        setEmomIntervalSec(undefined);
        setEmomMode(undefined);
        setInstructions(DEFAULT_CUSTOMIZER_INSTRUCTIONS);
        setMovements(buildDefaultCustomizerMovements());
        setGenerationMetadata(undefined);
      }
    }
    wasOpenRef.current = isOpen;
  }, [
    isOpen,
    currentMetcon,
    initialDiagnostics,
    initialGenerationOptionsSnapshot,
    initialCurrentGenerationOptions
  ]);

  useEffect(() => {
    if (prevMetconInventoryRef.current !== metconInventory) {
      prevMetconInventoryRef.current = metconInventory;
      if (
        generatorFeedbackStatus !== null &&
        formatMetconGenerationFeedback(generatorFeedbackStatus).requiresInventoryConfiguration &&
        metconInventory?.availabilityState === 'specified' &&
        !normalizeMetconUserInventory(metconInventory).hadInvalidFields
      ) {
        setGeneratorFeedbackStatus(null);
      }
    }
  }, [metconInventory, generatorFeedbackStatus]);

  // Adding single movement state & filters
  const [wodFilter, setWodFilter] = useState<'all' | 'corpo_libero'>('all');
  const [variantFilter, setVariantFilter] = useState<'all' | 'corpo_libero' | 'funzionale' | 'cardio'>('all');
  const [selectedVariantId, setSelectedVariantId] = useState<string>(
    () => variants.find(v => !isVariantArchived(v))?.id || ''
  );
  const [repsOrDistInput, setRepsOrDistInput] = useState('10 ripetizioni');
  const [weightKgInput, setWeightKgInput] = useState<number>(0);
  const [caloriesInput, setCaloriesInput] = useState<number>(0);
  const [distanceInput, setDistanceInput] = useState<number>(0);
  const [selectedSealId, setSelectedSealId] = useState<string>(ALL_CROSSFIT_WODS[0]?.id || '');

  const filteredWods = useMemo(() => {
    if (wodFilter === 'corpo_libero') {
      return ALL_CROSSFIT_WODS.filter(isBodyweightWod);
    }
    return ALL_CROSSFIT_WODS;
  }, [wodFilter]);

  const filteredVariants = useMemo(() => {
    const activeVariants = variants.filter(v => !isVariantArchived(v));
    if (variantFilter === 'corpo_libero') {
      return activeVariants.filter(v => classifyExerciseSemantics(v).isDynamicBodyweightStrength);
    }
    if (variantFilter === 'funzionale') {
      return activeVariants.filter(
        v => v.category === 'funzionale' || v.category === 'core' || v.category === 'metabolico'
      );
    }
    if (variantFilter === 'cardio') {
      return activeVariants.filter(v => v.category === 'cardio');
    }
    return activeVariants;
  }, [variants, variantFilter]);

  const activeVariantId = filteredVariants.some(v => v.id === selectedVariantId)
    ? selectedVariantId
    : filteredVariants[0]?.id || '';

  const activeSealId = filteredWods.some(w => w.id === selectedSealId)
    ? selectedSealId
    : filteredWods[0]?.id || '';

  const handleAddMovement = () => {
    if (type === 'interval') return;
    const selectedVariant = variants.find(
      v => v.id === activeVariantId && !isVariantArchived(v)
    );
    if (!selectedVariant) return;
    const name = selectedVariant.name;

    let formattedRepsOrDist = repsOrDistInput.trim();
    if (!formattedRepsOrDist) {
      if (caloriesInput > 0) formattedRepsOrDist = `${caloriesInput} cal`;
      else if (distanceInput > 0) formattedRepsOrDist = `${distanceInput} m`;
      else if (weightKgInput > 0) formattedRepsOrDist = `10 reps (${weightKgInput}kg)`;
      else formattedRepsOrDist = '10 reps';
    }

    const newMov: MetconMovementItem = {
      variantId: selectedVariant.id,
      name,
      repsOrDist: formattedRepsOrDist,
      weightKg: weightKgInput > 0 ? weightKgInput : undefined,
      caloriesKcal: caloriesInput > 0 ? caloriesInput : undefined,
      distanceMeters: distanceInput > 0 ? distanceInput : undefined,
      semanticSnapshot: buildMetconMovementSemanticSnapshot({
        variantId: selectedVariant.id,
        name,
        variants
      })
    };

    invalidateMetconDiagnostics();
    setMovements(prev => [...prev, newMov]);
    // Reset inputs
    setRepsOrDistInput('10 ripetizioni');
    setWeightKgInput(0);
    setCaloriesInput(0);
    setDistanceInput(0);
  };

  const computeNextMovement = (
    m: MetconMovementItem,
    patch: Partial<MetconMovementItem>
  ): MetconMovementItem => {
    const next: MetconMovementItem = { ...m, ...patch };
    if (
      'weightKg' in patch &&
      !('repsOrDist' in patch) &&
      !Object.is(m.weightKg, patch.weightKg)
    ) {
      next.repsOrDist = syncMovementWeightInRepsText(m, patch.weightKg);
    }

    const hasExplicitDurationSecPatch = 'durationSec' in patch;
    const repsOrDistChanged =
      'repsOrDist' in patch && !Object.is(m.repsOrDist, patch.repsOrDist);

    if (hasExplicitDurationSecPatch) {
      const patchedDuration = patch.durationSec;
      if (patchedDuration === undefined) {
        delete next.durationSec;
      } else {
        const isValidDuration =
          typeof patchedDuration === 'number' &&
          Number.isFinite(patchedDuration) &&
          patchedDuration > 0;
        const parsedNewSec = parsePrescribedSecondsValue(next.repsOrDist);
        const isCoherentWithReps =
          parsedNewSec === null || Math.abs(patchedDuration - parsedNewSec) <= 1e-6;
        if (
          !isValidDuration ||
          next.prescriptionUnit !== 'secondi' ||
          !isCoherentWithReps
        ) {
          return m;
        }
        next.durationSec = patchedDuration;
      }
    } else if (repsOrDistChanged && m.durationSec !== undefined) {
      const parsedNewSec = parsePrescribedSecondsValue(next.repsOrDist);
      if (parsedNewSec !== null) {
        next.durationSec = parsedNewSec;
      } else {
        delete next.durationSec;
      }
    }
    if (patch.name !== undefined) {
      const classification = classifyMetconMovementSemanticSnapshot(m.semanticSnapshot);
      const normalizedNewName = patch.name.trim().toLowerCase();
      if (classification.status === 'resolved') {
        const linkedVariant = m.variantId
          ? variants.find(v => v.id === m.variantId)
          : undefined;
        const expectedName = (
          linkedVariant?.name ??
          classification.snapshot.originalName ??
          m.name
        )
          .trim()
          .toLowerCase();
        if (normalizedNewName !== expectedName) {
          next.variantId = undefined;
          next.semanticSnapshot = buildUnresolvedMetconMovementSnapshot({
            originalVariantId: m.variantId ?? classification.snapshot.resolvedVariantId,
            originalName: patch.name.trim() || undefined
          });
        }
      } else if (classification.status === 'unresolved') {
        next.variantId = undefined;
        if (normalizedNewName !== m.name.trim().toLowerCase()) {
          next.semanticSnapshot = buildUnresolvedMetconMovementSnapshot({
            originalVariantId: classification.snapshot.originalVariantId ?? m.variantId,
            originalName: patch.name.trim() || undefined
          });
        }
      } else {
        if (m.variantId) {
          const linkedVariant = variants.find(v => v.id === m.variantId);
          const expectedName = (linkedVariant?.name ?? m.name).trim().toLowerCase();
          if (normalizedNewName !== expectedName) {
            next.variantId = undefined;
          }
        }
      }
    }
    return next;
  };

  const handleUpdateMovement = (index: number, patch: Partial<MetconMovementItem>) => {
    if (type === 'interval') return;
    const prevMov = movements[index];
    if (!prevMov) return;
    const computedNext = computeNextMovement(prevMov, patch);
    if (hasStructuralMovementChange(prevMov, computedNext)) {
      invalidateMetconDiagnostics();
    }
    setMovements(prev =>
      prev.map((m, i) => (i !== index ? m : computeNextMovement(m, patch)))
    );
  };

  const handleRemoveMovement = (index: number) => {
    if (type === 'interval') return;
    if (index < 0 || index >= movements.length) return;
    invalidateMetconDiagnostics();
    setMovements(prev => prev.filter((_, i) => i !== index));
  };

  const emomTimingState =
    type === 'emom'
      ? tryComputeEmomTiming({
          movementsCount: movements.length,
          targetRounds,
          emomIntervalSec,
          emomMode
        })
      : null;

  const tabataTimingState =
    type === 'tabata'
      ? resolveTabataTimingForRuntime({ targetRounds: tabataRounds })
      : null;

  const intervalPlanState =
    type === 'interval'
      ? currentMetcon?.type === 'interval' && currentMetcon.intervalSequence
        ? buildIntervalExecutionPlan(currentMetcon.intervalSequence)
        : ({
            ok: false as const,
            errors: ['Configurazione INTERVAL priva di intervalSequence valida.']
          })
      : null;

  const isLegacyEmomWithoutMode = Boolean(
    currentMetcon?.type === 'emom' &&
      currentMetcon.emomMode === undefined &&
      type === 'emom' &&
      emomMode === undefined
  );

  const handleApply = () => {
    if (type === 'emom' && !emomTimingState?.ok) {
      return;
    }
    if (type === 'tabata' && !tabataTimingState?.ok) {
      return;
    }
    if (type === 'interval' && !intervalPlanState?.ok) {
      return;
    }

    const nowMs = Date.now();
    const isSwitchingProtocolWithInterval = Boolean(
      currentMetcon &&
        (currentMetcon.type === 'interval' || type === 'interval') &&
        currentMetcon.type !== type
    );
    const preservedElapsed =
      currentMetcon && !isSwitchingProtocolWithInterval
        ? resolveMetconElapsedSec(currentMetcon, nowMs)
        : 0;
    const timeCapSec =
      type === 'emom' && emomTimingState?.ok
        ? emomTimingState.value.totalDurationSec
        : type === 'tabata' && tabataTimingState?.ok
        ? tabataTimingState.value.totalDurationSec
        : type === 'free'
        ? undefined
        : type === 'for_time'
        ? hasForTimeCap
          ? timeCapMin * 60
          : undefined
        : timeCapMin * 60;
    const nextTargetRounds =
      type === 'for_time' || type === 'emom'
        ? targetRounds
        : type === 'tabata'
        ? tabataRounds
        : type === 'rounds_cap' && roundsCapRefRounds > 0
        ? roundsCapRefRounds
        : undefined;
    const sameType = Boolean(currentMetcon && currentMetcon.type === type);

    let preservedFinishedBeforeCap = false;
    if (currentMetcon && sameType && type === 'for_time' && currentMetcon.finishedBeforeCap) {
      preservedFinishedBeforeCap = nextTargetRounds
        ? (currentMetcon.roundsCompleted || 0) >= nextTargetRounds
        : true;
    }

    const effectiveMovementsSource =
      type === 'interval' && currentMetcon?.type === 'interval' && currentMetcon.intervalSequence
        ? currentMetcon.movements && currentMetcon.movements.length > 0
          ? currentMetcon.movements
          : currentMetcon.intervalSequence.stations.flatMap(st => st.movements)
        : movements;

    const normalizedMovements = effectiveMovementsSource.map(m => ({
      ...m,
      weightKg: m.weightKg && m.weightKg > 0 ? m.weightKg : undefined,
      caloriesKcal: m.caloriesKcal && m.caloriesKcal > 0 ? m.caloriesKcal : undefined,
      distanceMeters: m.distanceMeters && m.distanceMeters > 0 ? m.distanceMeters : undefined,
      ...(m.semanticSnapshot !== undefined ? { semanticSnapshot: m.semanticSnapshot } : {})
    }));

    const intervalPlanRes =
      type === 'interval' && intervalPlanState?.ok ? intervalPlanState : null;

    const draftLog: MetconResultLog = {
      title: title.trim() || 'Metcon Personalizzato',
      type,
      movements: normalizedMovements,
      roundsCompleted: isSwitchingProtocolWithInterval ? 0 : currentMetcon?.roundsCompleted || 0,
      partialReps: isSwitchingProtocolWithInterval ? 0 : currentMetcon?.partialReps || 0,
      elapsedTimeSec: preservedElapsed,
      sensations: currentMetcon?.sensations ?? '',
      instructions: instructions.trim() || undefined,
      rpe: currentMetcon?.rpe,
      finishedBeforeCap: isSwitchingProtocolWithInterval ? false : preservedFinishedBeforeCap,
      timeCapSec:
        type === 'interval'
          ? currentMetcon?.type === 'interval' &&
            typeof currentMetcon.timeCapSec === 'number' &&
            Number.isFinite(currentMetcon.timeCapSec) &&
            currentMetcon.timeCapSec > 0
            ? currentMetcon.timeCapSec
            : undefined
          : timeCapSec,
      targetRounds: type === 'interval' ? undefined : nextTargetRounds,
      emomIntervalSec: type === 'emom' ? emomIntervalSec : undefined,
      ...(type === 'emom' ? { emomMode: resolveEffectiveEmomMode(emomMode) } : {}),
      ...(type === 'interval' && currentMetcon?.intervalSequence
        ? { intervalSequence: currentMetcon.intervalSequence }
        : {}),
      activeTimerStartedAt:
        !isSwitchingProtocolWithInterval && currentMetcon?.activeTimerStartedAt
          ? nowMs
          : undefined,
      ...(generationMetadata ? { generationMetadata: { ...generationMetadata } } : {})
    };

    const prevRecord = currentMetcon?.completionRecord;
    let nextCompletionRecord = undefined;
    let isUnchangedForCompletion = false;
    if (currentMetcon) {
      const prevMovs = currentMetcon.movements || [];
      const sameMovements =
        prevMovs.length === draftLog.movements.length &&
        prevMovs.every((mv, i) => {
          const other = draftLog.movements[i];
          return (
            mv.variantId === other.variantId &&
            mv.name === other.name &&
            mv.repsOrDist === other.repsOrDist &&
            mv.weightKg === other.weightKg &&
            mv.caloriesKcal === other.caloriesKcal &&
            mv.distanceMeters === other.distanceMeters &&
            mv.prescriptionUnit === other.prescriptionUnit &&
            mv.durationSec === other.durationSec
          );
        });
      const sameEmomMode =
        draftLog.type !== 'emom' ||
        (currentMetcon.emomMode ?? 'alternating_station') ===
          (draftLog.emomMode ?? 'alternating_station');
      isUnchangedForCompletion =
        currentMetcon.type === draftLog.type &&
        getEffectiveMetconTimeCapSec(currentMetcon) === getEffectiveMetconTimeCapSec(draftLog) &&
        currentMetcon.targetRounds === draftLog.targetRounds &&
        currentMetcon.emomIntervalSec === draftLog.emomIntervalSec &&
        sameEmomMode &&
        currentMetcon.roundsCompleted === draftLog.roundsCompleted &&
        currentMetcon.partialReps === draftLog.partialReps &&
        sameMovements;
    }

    if (draftLog.type === 'interval' && intervalPlanRes?.ok) {
      draftLog.intervalState =
        isUnchangedForCompletion && currentMetcon?.intervalState
          ? currentMetcon.intervalState
          : createInitialIntervalExecutionState(intervalPlanRes.value);
      if (!isUnchangedForCompletion) {
        draftLog.elapsedTimeSec = 0;
        draftLog.activeTimerStartedAt = undefined;
      }
    }

    if (prevRecord && currentMetcon) {
      if (isSwitchingProtocolWithInterval) {
        nextCompletionRecord = undefined;
      } else if (isUnchangedForCompletion) {
        nextCompletionRecord = { ...prevRecord };
      } else {
        const reevaluated = resolveMetconCompletionRecord(draftLog, nowMs, {
          userConfirmedComplete: false
        });
        nextCompletionRecord =
          reevaluated.timerOutcome === 'running' || reevaluated.timerOutcome === 'not_started'
            ? undefined
            : reevaluated;
      }
    }

    const finalLog: MetconResultLog = {
      ...draftLog,
      executionStatus: resolveMetconExecutionStatus(draftLog, nowMs),
      ...(nextCompletionRecord ? { completionRecord: nextCompletionRecord } : {})
    };

    onApply(finalLog);
    onClose();
  };

  // Preset templates
  const applyPreset = (
    presetKey: 'pdf_amrap8' | 'thruster_airbike' | 'core_cardio' | 'emom_10_alt'
  ) => {
    setGeneratorFeedbackStatus(null);
    setExecutionProtectionAlert(null);
    invalidateMetconDiagnostics();
    setGenerationMetadata(undefined);
    setEmomMode(presetKey === 'emom_10_alt' ? 'alternating_station' : undefined);
    setHasForTimeCap(false);
    setTabataRounds(TABATA_DEFAULT_ROUNDS);
    if (presetKey === 'pdf_amrap8') {
      setTitle("AMRAP 8' (PDF Day 1)");
      setType('amrap');
      setTimeCapMin(8);
      setTargetRounds(3);
      setRoundsCapRefRounds(0);
      setEmomIntervalSec(undefined);
      setInstructions(
        'AMRAP 8 minuti: alterna i tre movimenti mantenendo ritmo fluido, respirazione regolare e transizioni ordinate.'
      );
      setMovements([
        { variantId: 'goblet_squat_pausa', name: 'Goblet squat con KB', repsOrDist: '10 ripetizioni', weightKg: 16 },
        { variantId: 'push_up', name: 'Push-up a terra', repsOrDist: '8 ripetizioni' },
        { variantId: 'sit_up', name: 'Sit-up a terra', repsOrDist: '10 ripetizioni' }
      ].map(m => ({
        ...m,
        semanticSnapshot: buildMetconMovementSemanticSnapshot({ variantId: m.variantId, name: m.name, variants })
      })));
    } else if (presetKey === 'thruster_airbike') {
      setTitle('Metcon Thruster & Air Bike');
      setType('rounds_cap');
      setTargetRounds(3);
      setRoundsCapRefRounds(3);
      setTimeCapMin(10);
      setEmomIntervalSec(undefined);
      setInstructions(
        "3 giri entro il time cap di 10 minuti: gestisci il carico sui thruster e il ritmo su air bike per mantenere continuità fino all'ultimo giro."
      );
      setMovements([
        { variantId: 'thruster_bilanciere', name: 'Thruster con bilanciere', repsOrDist: '12 ripetizioni', weightKg: 35 },
        { variantId: 'air_bike', name: 'Air bike (Echo / Assault Bike)', repsOrDist: '15 calorie', caloriesKcal: 15 },
        { variantId: 'burpees_over_bar', name: 'Burpees over the bar', repsOrDist: '10 ripetizioni' }
      ].map(m => ({
        ...m,
        semanticSnapshot: buildMetconMovementSemanticSnapshot({ variantId: m.variantId, name: m.name, variants })
      })));
    } else if (presetKey === 'core_cardio') {
      setTitle('Core & Cardio Burn (Pallof + SkiErg)');
      setType('amrap');
      setTimeCapMin(10);
      setTargetRounds(3);
      setRoundsCapRefRounds(0);
      setEmomIntervalSec(undefined);
      setInstructions(
        'AMRAP 10 minuti: mantieni controllo posturale su Pallof press e plank, usando lo SkiErg per stabilizzare il ritmo tra i round.'
      );
      setMovements([
        { variantId: 'skierg', name: 'SkiErg Concept2', repsOrDist: '150 metri', distanceMeters: 150 },
        { variantId: 'pallof_press', name: 'Pallof press ai cavi / elastico', repsOrDist: '12 per lato', weightKg: 15 },
        { variantId: 'plank_isometrico', name: 'Plank (a terra o zavorrato)', repsOrDist: '40 secondi' },
        { variantId: 'wall_ball', name: 'Wall ball shot (Palla medica)', repsOrDist: '12 ripetizioni', weightKg: 6 }
      ].map(m => ({
        ...m,
        semanticSnapshot: buildMetconMovementSemanticSnapshot({ variantId: m.variantId, name: m.name, variants })
      })));
    } else if (presetKey === 'emom_10_alt') {
      setTitle('EMOM 10 Minuti');
      setType('emom');
      setTimeCapMin(10);
      setTargetRounds(5);
      setRoundsCapRefRounds(0);
      setEmomIntervalSec(60);
      setInstructions(
        "EMOM 10 minuti (5 rotazioni a stazioni alternate): completa la stazione entro l'intervallo lasciando recupero utile prima del minuto successivo."
      );
      setMovements([
        { name: 'Min 1: Air bike o Vogatore', repsOrDist: '12-15 calorie', caloriesKcal: 14 },
        { variantId: 'devil_press', name: 'Min 2: Devil press con manubri', repsOrDist: '8 ripetizioni', weightKg: 14 }
      ].map(m => ({
        ...m,
        semanticSnapshot: buildMetconMovementSemanticSnapshot({ variantId: m.variantId, name: m.name, variants })
      })));
    }
  };

  const handleGenerateRandom = () => {
    if (
      hasMetconExecutionEvidence(currentMetcon) ||
      hasMetconExecutionEvidence(session?.metconLog)
    ) {
      setGeneratorFeedbackStatus(null);
      setExecutionProtectionAlert(
        'Rigenerazione automatica bloccata: questo METCON ha già progressi o risultati registrati. Modifica i campi manualmente oppure azzera il WOD dalla seduta prima di rigenerarlo.'
      );
      return;
    }

    setExecutionProtectionAlert(null);
    const prevDiagnostics = metconUiDiagnostics;
    const contextAnalysis = session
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
    const gen: AnyGeneratedMetcon = generateRandomMetcon({
      mode: session ? 'executed' : 'standalone',
      variants,
      inventory: metconInventory,
      contextAnalysis,
      profileId: metconGenOptions.profileId,
      intensity: metconGenOptions.intensity,
      userLevel: metconGenOptions.userLevel
    });
    if (isIntervalGeneratedMetcon(gen)) {
      setMetconUiDiagnostics(prevDiagnostics);
      setGeneratorFeedbackStatus('invalid_options');
      return;
    }
    if (gen.status !== 'complete' || gen.allMovements.length === 0) {
      setMetconUiDiagnostics(prevDiagnostics);
      setGeneratorFeedbackStatus(
        gen.status === 'complete' ? 'insufficient_candidates' : gen.status
      );
      return;
    }
    const usedSnapshot = createMetconGenerationOptionsSnapshot({
      profileId: metconGenOptions.profileId,
      intensity: metconGenOptions.intensity,
      userLevel: metconGenOptions.userLevel
    });
    const nextRevision = proposalRevisionCounterRef.current + 1;
    proposalRevisionCounterRef.current = nextRevision;
    setGeneratorFeedbackStatus(null);
    setMetconUiDiagnostics(extractMetconUiDiagnostics(gen));
    setProposalOptionsSnapshot(usedSnapshot);
    setProposalRevision(nextRevision);
    setTitle(gen.title);
    setType(gen.type);
    setTimeCapMin(gen.durationMin);
    setHasForTimeCap(gen.type === 'for_time' && Boolean(gen.timeCapSec && gen.timeCapSec > 0));
    setTargetRounds(gen.targetRounds || 3);
    setRoundsCapRefRounds(0);
    setEmomIntervalSec(gen.emomIntervalSec);
    setEmomMode(gen.type === 'emom' ? gen.emomMode : undefined);
    setMovements(gen.allMovements.map(m => ({
      ...m,
      semanticSnapshot: m.semanticSnapshot || buildMetconMovementSemanticSnapshot({ variantId: m.variantId, name: m.name, variants })
    })));
    setInstructions(gen.instructions);
    setGenerationMetadata(gen.generationMetadata ? { ...gen.generationMetadata } : undefined);
  };

  const handleApplyNavySeal = (wodId: string) => {
    const wod = ALL_CROSSFIT_WODS.find(w => w.id === wodId);
    if (!wod) return;
    setGeneratorFeedbackStatus(null);
    setExecutionProtectionAlert(null);
    invalidateMetconDiagnostics();
    const log = toNavySealMetconResultLog(wod, variants);
    setGenerationMetadata(undefined);
    setEmomMode(log.type === 'emom' ? log.emomMode : undefined);
    setTitle(log.title);
    setType(log.type);
    setHasForTimeCap(log.type === 'for_time' && Boolean(log.timeCapSec && log.timeCapSec > 0));
    setTimeCapMin(log.timeCapSec ? Math.round(log.timeCapSec / 60) : 30);
    setTargetRounds(log.targetRounds || 1);
    setTabataRounds(TABATA_DEFAULT_ROUNDS);
    setRoundsCapRefRounds(log.type === 'rounds_cap' && log.targetRounds ? log.targetRounds : 0);
    setEmomIntervalSec(log.type === 'emom' ? log.emomIntervalSec : undefined);
    setMovements(log.movements.map(m => ({
      ...m,
      semanticSnapshot: m.semanticSnapshot || buildMetconMovementSemanticSnapshot({ variantId: m.variantId, name: m.name, variants })
    })));
    setInstructions(log.instructions || '');
  };

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={onClose}
      role="dialog"
      ariaLabelledBy={titleId}
      size="lg"
      placement="bottom-sm-center"
      panelClassName="bg-zinc-900 border-t sm:border border-zinc-800 rounded-t-3xl sm:rounded-3xl w-full max-h-[90dvh] flex flex-col overflow-hidden shadow-2xl sheet-panel-enter"
    >
      <div
        aria-hidden="true"
        className="sm:hidden w-10 h-1 bg-zinc-700 rounded-full mx-auto mt-2.5 shrink-0"
      />

      {/* Header */}
      <div className="p-4 sm:p-5 border-b border-zinc-800 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <div className="p-2 rounded-xl bg-orange-500/20 text-orange-400 shrink-0">
            <Flame className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <span className="text-[10px] font-bold uppercase tracking-wider text-orange-400">
              Personalizza Circuito
            </span>
            <h2 id={titleId} className="text-base font-bold text-white truncate">
              Crea o Modifica Metcon
            </h2>
          </div>
        </div>
        <ModalCloseButton onClick={onClose} ariaLabel="Chiudi personalizzazione Metcon" />
      </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {/* Quick presets */}
          <div>
            <div className="text-[11px] font-bold text-zinc-400 mb-1.5 uppercase tracking-wider flex items-center justify-between flex-wrap gap-1.5">
              <span className="flex items-center gap-1">
                <Sparkles className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                Template & Generatore
              </span>
              <span className="text-[10px] text-orange-400 font-mono">1 Cardio (Cal) + 2/3 Funz.</span>
            </div>
            <div className="flex gap-2 overflow-x-auto pb-1 no-scrollbar">
              <button
                type="button"
                onClick={handleGenerateRandom}
                className="min-h-[44px] px-3 py-2 rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 hover:from-orange-400 hover:to-amber-400 text-zinc-950 text-xs font-black whitespace-nowrap shadow-md flex items-center gap-1 active:scale-95 transition-all shrink-0"
              >
                <Dices className="w-3.5 h-3.5 shrink-0" />
                <span>🎲 Genera Casuale (9-15')</span>
              </button>
              <button
                type="button"
                onClick={() => applyPreset('pdf_amrap8')}
                className="min-h-[44px] px-3 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-300 font-semibold whitespace-nowrap border border-zinc-700 shrink-0"
              >
                📄 PDF Originale AMRAP 8'
              </button>
              <button
                type="button"
                onClick={() => applyPreset('thruster_airbike')}
                className="min-h-[44px] px-3 py-2 rounded-xl bg-orange-500/15 hover:bg-orange-500/25 text-xs text-orange-300 font-semibold whitespace-nowrap border border-orange-500/30 shrink-0"
              >
                ⚡ Thruster + Air Bike
              </button>
              <button
                type="button"
                onClick={() => applyPreset('core_cardio')}
                className="min-h-[44px] px-3 py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 text-xs text-emerald-300 font-semibold whitespace-nowrap border border-emerald-500/30 shrink-0"
              >
                🛡️ Pallof + Plank + SkiErg
              </button>
              <button
                type="button"
                onClick={() => applyPreset('emom_10_alt')}
                className="min-h-[44px] px-3 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-300 font-semibold whitespace-nowrap border border-zinc-700 shrink-0"
              >
                ⏱️ EMOM 10 Min
              </button>
            </div>

            <div className="mt-2">
              <MetconGenerationOptionsPanel
                value={metconGenOptions}
                onChange={setMetconGenOptions}
                modeContext={session ? 'executed' : 'standalone'}
                compact
              />
            </div>

            {executionProtectionAlert && (
              <div
                data-testid="customizer-metcon-execution-protection"
                className="mt-2 p-2.5 border rounded-xl bg-amber-500/10 border-amber-500/35 text-amber-200 text-xs"
              >
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  <div className="space-y-0.5 min-w-0">
                    <div className="font-bold uppercase tracking-wider text-[11px] text-amber-300">
                      METCON già avviato o completato
                    </div>
                    <p role="alert">{executionProtectionAlert}</p>
                  </div>
                </div>
              </div>
            )}

            {generatorFeedback && generatorFeedback.isError && (
              <div
                data-testid="customizer-metcon-feedback"
                data-feedback-tone={generatorFeedback.tone}
                className={`mt-2 p-2.5 border rounded-xl space-y-2 text-xs ${
                  generatorFeedback.tone === 'error'
                    ? 'bg-red-500/10 border-red-500/35 text-red-200'
                    : 'bg-amber-500/10 border-amber-500/35 text-amber-200'
                }`}
              >
                <div className="flex items-start gap-2">
                  {generatorFeedback.tone === 'error' ? (
                    <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  )}
                  <div className="space-y-0.5 min-w-0">
                    <div
                      className={`font-bold uppercase tracking-wider text-[11px] ${
                        generatorFeedback.tone === 'error' ? 'text-red-300' : 'text-amber-300'
                      }`}
                    >
                      {generatorFeedback.title}
                    </div>
                    <p role={generatorFeedback.tone === 'error' ? 'alert' : 'status'}>
                      {generatorFeedback.message}
                    </p>
                  </div>
                </div>
                {generatorFeedback.requiresInventoryConfiguration && (
                  <button
                    type="button"
                    onClick={() => setShowInventoryModal(true)}
                    className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-orange-500 hover:bg-orange-400 text-zinc-950 font-bold text-xs uppercase tracking-wider flex items-center justify-center transition-colors"
                  >
                    Configura inventario
                  </button>
                )}
              </div>
            )}

            {(() => {
              const hasStaleGenerationOptions = Boolean(
                proposalOptionsSnapshot !== null &&
                  !areMetconGenerationOptionsSnapshotsEqual(
                    toComparableCustomizerSnapshot(proposalOptionsSnapshot),
                    toComparableCustomizerSnapshot(metconGenOptions)
                  )
              );
              if (!metconUiDiagnostics && !hasStaleGenerationOptions) {
                return null;
              }
              return (
                <div className="mt-2">
                  <MetconGenerationDiagnosticsBanner
                    diagnostics={metconUiDiagnostics}
                    hasStaleGenerationOptions={hasStaleGenerationOptions}
                    proposalRevision={proposalRevision}
                    testIdPrefix="customizer-metcon"
                  />
                </div>
              );
            })()}

            {/* CrossFit & Navy SEAL WOD Loader */}
            <div className="mt-2 p-2.5 bg-sky-950/25 border border-sky-500/30 rounded-xl space-y-2">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <span className="text-[10px] font-bold text-sky-300 flex items-center gap-1">
                  <Shield className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                  <span>Carica WOD Storico</span>
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setWodFilter('all')}
                    className={`min-h-[36px] px-2.5 py-1 rounded-md text-[10px] font-bold border transition-colors ${
                      wodFilter === 'all'
                        ? 'bg-sky-500 text-zinc-950 border-sky-400'
                        : 'bg-zinc-900 text-zinc-400 border-zinc-700/80 hover:text-white'
                    }`}
                  >
                    Tutti
                  </button>
                  <button
                    type="button"
                    onClick={() => setWodFilter('corpo_libero')}
                    className={`min-h-[36px] px-2.5 py-1 rounded-md text-[10px] font-bold border transition-colors ${
                      wodFilter === 'corpo_libero'
                        ? 'bg-emerald-500 text-zinc-950 border-emerald-400'
                        : 'bg-zinc-900 text-zinc-400 border-zinc-700/80 hover:text-white'
                    }`}
                  >
                    Corpo libero
                  </button>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <select
                  value={activeSealId}
                  onChange={e => setSelectedSealId(e.target.value)}
                  aria-label="Seleziona WOD CrossFit o Navy SEAL"
                  className="flex-1 min-w-0 min-h-[44px] bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1.5 text-xs text-white truncate focus:outline-none focus:border-sky-500"
                >
                  <optgroup label="The Girls (CrossFit Benchmark)">
                    {filteredWods.filter(w => w.category === 'the_girls').map(w => (
                      <option key={w.id} value={w.id}>{w.name} ({w.durationMin}')</option>
                    ))}
                  </optgroup>
                  <optgroup label="Navy SEAL & Special Ops">
                    {NAVY_SEAL_WORKOUTS.filter(w => filteredWods.some(fw => fw.id === w.id)).map(w => (
                      <option key={w.id} value={w.id}>{w.name} ({w.durationMin}')</option>
                    ))}
                  </optgroup>
                  <optgroup label="Hero WOD CrossFit">
                    {filteredWods.filter(w => w.category === 'cf_hero').map(w => (
                      <option key={w.id} value={w.id}>{w.name} ({w.durationMin}')</option>
                    ))}
                  </optgroup>
                  <optgroup label="Benchmark & Chipper">
                    {filteredWods.filter(w => w.category === 'benchmark_chipper').map(w => (
                      <option key={w.id} value={w.id}>{w.name} ({w.durationMin}')</option>
                    ))}
                  </optgroup>
                </select>
                <button
                  type="button"
                  onClick={() => handleApplyNavySeal(activeSealId)}
                  className="min-h-[44px] px-3 py-1.5 bg-sky-500 hover:bg-sky-400 text-zinc-950 rounded-lg text-[11px] font-black shrink-0"
                >
                  Carica WOD
                </button>
              </div>
            </div>
          </div>

          {/* Form details */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-zinc-400 mb-1">
                Nome / Titolo Metcon
              </label>
              <input
                type="text"
                value={title}
                onFocus={e => e.currentTarget.select()}
                onChange={e => setTitle(e.target.value)}
                placeholder="Es. AMRAP 8', 3 giri a tempo, EMOM..."
                className="w-full bg-zinc-800 border border-zinc-700 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-orange-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-zinc-400 mb-1">
                Tipo di Circuito
              </label>
              <select
                value={type}
                onChange={e => {
                  const nextType = e.target.value as typeof type;
                  if (nextType === type) return;
                  invalidateMetconDiagnostics();
                  setType(nextType);
                  if (nextType === 'interval' && currentMetcon?.type === 'interval') {
                    setMovements(
                      currentMetcon.movements && currentMetcon.movements.length > 0
                        ? currentMetcon.movements.map(m => ({ ...m }))
                        : (currentMetcon.intervalSequence?.stations.flatMap(st =>
                            st.movements.map(m => ({ ...m }))
                          ) ?? [])
                    );
                  } else if (nextType === 'tabata' && type !== 'tabata') {
                    setTabataRounds(deriveInitialTabataRounds(currentMetcon));
                  } else if (nextType === 'for_time' && type !== 'for_time') {
                    setHasForTimeCap(
                      Boolean(
                        currentMetcon?.type === 'for_time' &&
                          currentMetcon.timeCapSec &&
                          currentMetcon.timeCapSec > 0
                      )
                    );
                    if (type === 'emom') {
                      setTargetRounds(
                        currentMetcon?.type === 'for_time' && currentMetcon.targetRounds
                          ? currentMetcon.targetRounds
                          : 3
                      );
                    }
                  } else if (nextType === 'rounds_cap' && type !== 'rounds_cap') {
                    setRoundsCapRefRounds(
                      currentMetcon?.type === 'rounds_cap' && currentMetcon.targetRounds
                        ? currentMetcon.targetRounds
                        : 0
                    );
                    if (type === 'tabata') {
                      setTimeCapMin(10);
                    }
                  } else if (nextType === 'amrap' && type !== 'amrap') {
                    if (type === 'tabata') {
                      setTimeCapMin(8);
                    }
                  }
                  if (nextType !== 'emom') {
                    setEmomIntervalSec(undefined);
                    setEmomMode(undefined);
                  }
                }}
                aria-label="Tipo di Circuito"
                className="w-full bg-zinc-800 border border-zinc-700 rounded-xl px-2.5 py-2 text-xs text-white"
              >
                <option value="amrap">AMRAP (As Many Rounds As Possible)</option>
                <option value="rounds_cap">Giri a tempo (Time Cap)</option>
                <option value="for_time">For Time</option>
                <option value="emom">EMOM (Every Minute on the Minute)</option>
                <option value="tabata">Tabata</option>
                <option value="free">Libero / Senza timer fisso</option>
                {currentMetcon?.type === 'interval' && (
                  <option value="interval">Interval (Sequenza strutturata)</option>
                )}
              </select>
            </div>

            {type === 'amrap' || type === 'rounds_cap' ? (
              <div>
                <label className="block text-xs font-semibold text-zinc-400 mb-1">
                  {type === 'amrap' ? 'Durata (Minuti)' : 'Finestra Time Cap (Minuti)'}
                </label>
                <EditableNumberInput
                  min={1}
                  max={METRIC_LIMITS.METCON_TIME_CAP_MIN_MAX}
                  fallbackValue={type === 'amrap' ? 8 : 10}
                  value={timeCapMin}
                  onChange={val => {
                    if (Object.is(val, timeCapMin)) return;
                    invalidateMetconDiagnostics();
                    setTimeCapMin(val);
                  }}
                  ariaLabel="Durata o Time Cap in minuti"
                  className="w-full bg-zinc-800 border border-zinc-700 rounded-xl px-3 py-2 text-xs text-white text-center font-mono font-bold focus:outline-none focus:border-orange-500"
                />
              </div>
            ) : type === 'for_time' ? (
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-semibold text-zinc-400">
                    Time Cap (opz.)
                  </label>
                  <label className="flex items-center gap-1 text-[10px] text-zinc-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={hasForTimeCap}
                      onChange={e => {
                        const nextHasCap = e.target.checked;
                        if (nextHasCap === hasForTimeCap) return;
                        invalidateMetconDiagnostics();
                        setHasForTimeCap(nextHasCap);
                      }}
                      aria-label="Attiva Time Cap For Time"
                      className="rounded text-orange-500 bg-zinc-800 border-zinc-700"
                    />
                    <span>Attivo</span>
                  </label>
                </div>
                {hasForTimeCap ? (
                  <EditableNumberInput
                    min={1}
                    max={METRIC_LIMITS.METCON_TIME_CAP_MIN_MAX}
                    fallbackValue={10}
                    value={timeCapMin}
                    onChange={val => {
                      if (Object.is(val, timeCapMin)) return;
                      invalidateMetconDiagnostics();
                      setTimeCapMin(val);
                    }}
                    ariaLabel="Durata o Time Cap in minuti"
                    className="w-full bg-zinc-800 border border-zinc-700 rounded-xl px-3 py-2 text-xs text-white text-center font-mono font-bold focus:outline-none focus:border-orange-500"
                  />
                ) : (
                  <div className="w-full bg-zinc-900/70 border border-zinc-800 rounded-xl px-3 py-2 text-[11px] text-zinc-400 text-center italic">
                    Nessun Time Cap
                  </div>
                )}
              </div>
            ) : type === 'tabata' ? (
              <div>
                <div className="flex items-center justify-between gap-1 mb-1">
                  <label className="block text-xs font-semibold text-zinc-400">
                    Round Tabata (20s/10s)
                  </label>
                  {tabataTimingState?.ok && (
                    <span
                      data-testid="tabata-customizer-summary"
                      className="text-[10px] text-orange-400 font-mono font-semibold"
                    >
                      {formatEmomDurationLabel(tabataTimingState.value.totalDurationSec)} ({tabataTimingState.value.totalDurationSec}s)
                    </span>
                  )}
                </div>
                <EditableNumberInput
                  min={1}
                  max={METRIC_LIMITS.METCON_ROUNDS_MAX}
                  fallbackValue={TABATA_DEFAULT_ROUNDS}
                  value={tabataRounds}
                  onChange={val => {
                    if (Object.is(val, tabataRounds)) return;
                    invalidateMetconDiagnostics();
                    setTabataRounds(val);
                  }}
                  ariaLabel="Round Tabata"
                  className="w-full bg-zinc-800 border border-zinc-700 rounded-xl px-3 py-2 text-xs text-white text-center font-mono font-bold focus:outline-none focus:border-orange-500"
                />
                {tabataTimingState && !tabataTimingState.ok && (
                  <p className="mt-1 text-[11px] font-semibold text-amber-300">
                    {tabataTimingState.error}
                  </p>
                )}
              </div>
            ) : type === 'emom' ? (
              <div>
                <label className="block text-xs font-semibold text-zinc-400 mb-1">
                  Frazione Intervallo
                </label>
                <select
                  value={emomIntervalSec ?? ''}
                  onChange={e => {
                    const nextInterval = e.target.value ? Number(e.target.value) : undefined;
                    if (Object.is(nextInterval, emomIntervalSec)) return;
                    invalidateMetconDiagnostics();
                    setEmomIntervalSec(nextInterval);
                  }}
                  aria-label="Frazione Intervallo EMOM"
                  className="w-full bg-zinc-800 border border-zinc-700 rounded-xl px-2.5 py-2 text-xs text-white font-mono"
                >
                  <option value="">Predefinito (60s)</option>
                  <option value={30}>30 secondi (E30S)</option>
                  <option value={45}>45 secondi (E45S)</option>
                  <option value={60}>1 minuto (60s - Standard)</option>
                  <option value={90}>1m 30s (90s)</option>
                  <option value={120}>2 minuti (120s - E2MOM)</option>
                </select>
              </div>
            ) : type === 'interval' ? (
              <div className="flex flex-col justify-end pb-1">
                {intervalPlanState?.ok ? (
                  <span
                    data-testid="interval-customizer-summary"
                    className="text-[11px] font-mono text-cyan-300"
                  >
                    {currentMetcon?.intervalSequence?.stations.length ?? 0} stazioni ·{' '}
                    {intervalPlanState.value.stationSlots.length} slot pianificati
                    {intervalPlanState.value.durationSummary.prescribedDurationSec !== null
                      ? ` · ${intervalPlanState.value.durationSummary.prescribedDurationSec}s`
                      : ' · Misto / durata variabile'}
                  </span>
                ) : (
                  <div
                    role="alert"
                    data-testid="customizer-interval-invalid-alert"
                    className="p-2 rounded-xl bg-red-500/10 border border-red-500/35 text-[11px] font-semibold text-red-200"
                  >
                    {intervalPlanState?.errors[0] ||
                      'Configurazione INTERVAL non valida: controlla la sequenza o cambia formato.'}
                  </div>
                )}
              </div>
            ) : (
              <div className="flex items-end pb-2">
                <span className="text-[11px] text-zinc-400 italic">
                  Nessun limite di tempo o target fisso
                </span>
              </div>
            )}

            {type === 'rounds_cap' && (
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-zinc-400 mb-1">
                  Giri di riferimento (opzionale — non ferma la finestra)
                </label>
                <EditableNumberInput
                  min={0}
                  max={METRIC_LIMITS.METCON_ROUNDS_MAX}
                  allowEmptyZero={true}
                  placeholder="Nessuno"
                  value={roundsCapRefRounds}
                  onChange={val => {
                    if (Object.is(val, roundsCapRefRounds)) return;
                    invalidateMetconDiagnostics();
                    setRoundsCapRefRounds(val);
                  }}
                  ariaLabel="Giri riferimento Rounds Cap"
                  className="w-full bg-zinc-800 border border-zinc-700 rounded-xl px-3 py-2 text-xs text-white text-center font-mono font-bold focus:outline-none focus:border-orange-500"
                />
              </div>
            )}

            {(type === 'for_time' || type === 'emom') && (
              <div className="sm:col-span-2 space-y-2.5">
                {type === 'emom' && (
                  <div className="bg-zinc-950/70 border border-zinc-800 rounded-2xl p-2.5 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-zinc-300 uppercase tracking-wider">
                        Modalità EMOM
                      </span>
                      {isLegacyEmomWithoutMode && (
                        <span className="text-[10px] font-semibold text-amber-300 bg-amber-500/15 border border-amber-500/30 px-2 py-0.5 rounded-md">
                          Legacy equivalente: Alternating Station
                        </span>
                      )}
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        aria-pressed={resolveEffectiveEmomMode(emomMode) === 'alternating_station'}
                        onClick={() => {
                          if (resolveEffectiveEmomMode(emomMode) === 'alternating_station') return;
                          invalidateMetconDiagnostics();
                          setEmomMode('alternating_station');
                        }}
                        className={`px-2.5 py-2 rounded-xl border text-left transition-all ${
                          resolveEffectiveEmomMode(emomMode) === 'alternating_station'
                            ? 'bg-orange-500/20 border-orange-500/50 text-orange-200'
                            : 'bg-zinc-900 border-zinc-700/70 text-zinc-400 hover:text-white'
                        }`}
                      >
                        <div className="text-xs font-bold">Alternating Station</div>
                        <div className="text-[10px] opacity-80 leading-tight mt-0.5">
                          1 movimento per intervallo a rotazione
                        </div>
                      </button>
                      <button
                        type="button"
                        aria-pressed={resolveEffectiveEmomMode(emomMode) === 'all_movements'}
                        onClick={() => {
                          if (resolveEffectiveEmomMode(emomMode) === 'all_movements') return;
                          invalidateMetconDiagnostics();
                          setEmomMode('all_movements');
                        }}
                        className={`px-2.5 py-2 rounded-xl border text-left transition-all ${
                          resolveEffectiveEmomMode(emomMode) === 'all_movements'
                            ? 'bg-orange-500/20 border-orange-500/50 text-orange-200'
                            : 'bg-zinc-900 border-zinc-700/70 text-zinc-400 hover:text-white'
                        }`}
                      >
                        <div className="text-xs font-bold">All Movements</div>
                        <div className="text-[10px] opacity-80 leading-tight mt-0.5">
                          Tutti i movimenti in ogni intervallo
                        </div>
                      </button>
                    </div>
                    <p className="text-[11px] text-zinc-400 leading-snug">
                      {resolveEffectiveEmomMode(emomMode) === 'alternating_station'
                        ? 'Ogni intervallo è dedicato a un solo esercizio in sequenza ciclica. Intervalli totali = movimenti × rotazioni.'
                        : 'Tutti i movimenti vengono completati dentro ogni singolo intervallo. Intervalli totali = numero di intervalli.'}
                    </p>
                  </div>
                )}

                <div>
                  <div className="flex items-center justify-between gap-2 mb-1 flex-wrap">
                    <label className="block text-xs font-semibold text-zinc-400">
                      {type === 'emom'
                        ? resolveEffectiveEmomMode(emomMode) === 'alternating_station'
                          ? 'Numero di Rotazioni Complete'
                          : 'Numero di Intervalli'
                        : 'Numero di Giri Target'}
                    </label>
                    {type === 'emom' && emomTimingState?.ok && (
                      <span
                        data-testid="emom-customizer-summary"
                        className="text-[10px] text-orange-400 font-mono font-semibold"
                      >
                        {emomTimingState.value.effectiveMode === 'alternating_station'
                          ? `${movements.length} mov. × ${targetRounds} rotazioni = ${emomTimingState.value.totalIntervals} intervalli · ${formatEmomDurationLabel(emomTimingState.value.totalDurationSec)} (${emomTimingState.value.totalDurationSec}s)`
                          : `${emomTimingState.value.totalIntervals} intervalli (tutti i ${movements.length} mov.) · ${formatEmomDurationLabel(emomTimingState.value.totalDurationSec)} (${emomTimingState.value.totalDurationSec}s)`}
                      </span>
                    )}
                  </div>
                  <EditableNumberInput
                    min={1}
                    max={METRIC_LIMITS.METCON_ROUNDS_MAX}
                    fallbackValue={3}
                    value={targetRounds}
                    onChange={val => {
                      if (Object.is(val, targetRounds)) return;
                      invalidateMetconDiagnostics();
                      setTargetRounds(val);
                    }}
                    ariaLabel={
                      type === 'emom'
                        ? resolveEffectiveEmomMode(emomMode) === 'alternating_station'
                          ? 'Numero di rotazioni complete EMOM'
                          : 'Numero di intervalli EMOM'
                        : 'Numero giri target'
                    }
                    className="w-full bg-zinc-800 border border-zinc-700 rounded-xl px-3 py-2 text-xs text-white text-center font-mono font-bold focus:outline-none focus:border-orange-500"
                  />
                  {type === 'emom' && emomTimingState && !emomTimingState.ok && (
                    <p className="mt-1.5 text-[11px] font-semibold text-amber-300">
                      {emomTimingState.error}
                    </p>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* List of current movements in metcon (Inline editable unless INTERVAL) */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-bold text-zinc-300 uppercase tracking-wider">
                Movimenti nel Circuito ({movements.length})
              </span>
              <span className="text-[11px] text-zinc-500">
                {type === 'interval'
                  ? 'Stazioni INTERVAL bloccate in sola lettura'
                  : 'Tocca qualsiasi campo per modificare'}
              </span>
            </div>

            {type === 'interval' && (
              <div
                data-testid="customizer-interval-locked-notice"
                role="note"
                className="mb-2.5 p-2.5 rounded-xl bg-cyan-950/35 border border-cyan-500/30 text-[11px] text-cyan-200 leading-snug"
              >
                In modalità INTERVAL i movimenti sono collegati alle stazioni della sequenza e non possono essere modificati da questa schermata. Puoi aggiornare titolo e note oppure convertire il formato dal selettore sopra.
              </div>
            )}

            <div className="space-y-2">
              {movements.map((mov, idx) => {
                const linkedVariant = mov.variantId
                  ? variants.find(v => v.id === mov.variantId)
                  : undefined;
                const isArchivedMovement = Boolean(
                  linkedVariant && isVariantArchived(linkedVariant)
                );
                const isMissingFromCatalog = Boolean(mov.variantId && !linkedVariant);
                return (
                <div
                  key={idx}
                  className="p-2.5 bg-zinc-800/80 border border-zinc-700 rounded-2xl space-y-1.5"
                >
                  <div className="flex items-center gap-2">
                    <span className="w-5 h-5 rounded-lg bg-orange-500/20 text-orange-400 font-bold text-[11px] flex items-center justify-center shrink-0">
                      {idx + 1}
                    </span>
                    <input
                      type="text"
                      value={mov.name}
                      disabled={type === 'interval'}
                      onFocus={e => e.currentTarget.select()}
                      onChange={e => handleUpdateMovement(idx, { name: e.target.value })}
                      className="flex-1 min-w-0 bg-zinc-900 border border-zinc-700/80 rounded-lg px-2 py-1 text-xs font-bold text-white disabled:opacity-60 disabled:cursor-not-allowed focus:outline-none focus:border-orange-500"
                    />
                    {isArchivedMovement && (
                      <span className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-[10px] font-semibold text-amber-300 shrink-0">
                        Archiviato
                      </span>
                    )}
                    {isMissingFromCatalog && (
                      <span className="px-1.5 py-0.5 rounded bg-zinc-700/60 border border-zinc-600/70 text-[10px] font-semibold text-zinc-300 shrink-0">
                        Fuori catalogo
                      </span>
                    )}
                    <button
                      type="button"
                      disabled={type === 'interval'}
                      onClick={() => handleRemoveMovement(idx)}
                      className="min-w-[44px] min-h-[44px] flex items-center justify-center text-zinc-500 hover:text-red-400 disabled:opacity-40 disabled:cursor-not-allowed rounded-lg hover:bg-zinc-700 shrink-0"
                      title="Rimuovi"
                      aria-label={`Rimuovi movimento ${idx + 1}`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="grid grid-cols-3 gap-1.5 sm:pl-7">
                    <div>
                      <span className="block text-[9px] text-zinc-400 mb-0.5">Rip. / Target</span>
                      <input
                        type="text"
                        value={mov.repsOrDist}
                        disabled={type === 'interval'}
                        onFocus={e => e.currentTarget.select()}
                        onChange={e => handleUpdateMovement(idx, { repsOrDist: e.target.value })}
                        className="w-full bg-zinc-900 border border-zinc-700/80 rounded-lg px-2 py-1 text-[11px] text-orange-300 font-semibold disabled:opacity-60 disabled:cursor-not-allowed focus:outline-none focus:border-orange-500"
                      />
                    </div>
                    <div>
                      <span className="block text-[9px] text-zinc-400 mb-0.5">Carico (kg)</span>
                      <EditableNumberInput
                        min={0}
                        max={METRIC_LIMITS.METCON_WEIGHT_KG_MAX}
                        allowDecimal={true}
                        allowEmptyZero={true}
                        disabled={type === 'interval'}
                        placeholder="-"
                        value={mov.weightKg || 0}
                        onChange={val => handleUpdateMovement(idx, { weightKg: val > 0 ? val : undefined })}
                        ariaLabel={`Carico movimento ${idx + 1}`}
                        className="w-full bg-zinc-900 border border-zinc-700/80 rounded-lg px-2 py-1 text-[11px] font-mono text-white text-center disabled:opacity-60 disabled:cursor-not-allowed focus:outline-none focus:border-orange-500"
                      />
                    </div>
                    {(() => {
                      const isDistanceMovement =
                        mov.distanceMeters !== undefined ||
                        (!mov.caloriesKcal &&
                          /\b\d*\s*(?:m|km|metr[io]?)\b/i.test(mov.repsOrDist || ''));
                      return (
                        <div>
                          <span className="block text-[9px] text-zinc-400 mb-0.5">
                            {isDistanceMovement ? 'Metri (m)' : 'Cal / Metri'}
                          </span>
                          <EditableNumberInput
                            min={0}
                            max={
                              isDistanceMovement
                                ? METRIC_LIMITS.DISTANCE_METERS_MAX
                                : METRIC_LIMITS.CALORIES_MAX
                            }
                            allowEmptyZero={true}
                            disabled={type === 'interval'}
                            placeholder="-"
                            value={
                              isDistanceMovement
                                ? (mov.distanceMeters ?? 0)
                                : (mov.caloriesKcal ?? 0)
                            }
                            onChange={val => {
                              if (isDistanceMovement) {
                                handleUpdateMovement(idx, { distanceMeters: val });
                              } else {
                                handleUpdateMovement(idx, {
                                  caloriesKcal: val > 0 ? val : undefined
                                });
                              }
                            }}
                            ariaLabel={`Calorie o metri movimento ${idx + 1}`}
                            className="w-full bg-zinc-900 border border-zinc-700/80 rounded-lg px-2 py-1 text-[11px] font-mono text-cyan-300 text-center disabled:opacity-60 disabled:cursor-not-allowed focus:outline-none focus:border-orange-500"
                          />
                        </div>
                      );
                    })()}
                  </div>
                </div>
                );
              })}
            </div>
          </div>

          {/* Add movement section from database */}
          <div className="bg-zinc-950/70 border border-zinc-800 p-3 rounded-2xl space-y-2.5">
            <span className="text-xs font-bold text-zinc-300 uppercase tracking-wider flex items-center gap-1.5">
              <Plus className="w-4 h-4 text-emerald-400" />
              Aggiungi Esercizio dal Database
            </span>

            <div className="flex flex-wrap gap-1.5">
              {([
                { id: 'all', label: 'Tutti' },
                { id: 'corpo_libero', label: 'Corpo libero' },
                { id: 'funzionale', label: 'Funzionali' },
                { id: 'cardio', label: 'Cardio' }
              ] as const).map(tab => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setVariantFilter(tab.id)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors ${
                    variantFilter === tab.id
                      ? 'bg-emerald-500 text-zinc-950 border-emerald-400'
                      : 'bg-zinc-900 text-zinc-400 border-zinc-800 hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div>
              <label className="block text-[11px] text-zinc-400 mb-1">
                Seleziona Esercizio ({filteredVariants.length} disponibili)
              </label>
              <select
                value={activeVariantId}
                onChange={e => setSelectedVariantId(e.target.value)}
                className="w-full bg-zinc-900 border border-zinc-700 rounded-xl px-2.5 py-2 text-xs text-white"
              >
                {filteredVariants.length === 0 ? (
                  <option value="">Nessun esercizio disponibile</option>
                ) : (
                  filteredVariants.map(v => (
                    <option key={v.id} value={v.id}>
                      {v.name} ({v.category} • {v.equipment})
                    </option>
                  ))
                )}
              </select>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <div>
                <label className="block text-[10px] text-zinc-400 mb-0.5">
                  Ripetizioni / Testo
                </label>
                <input
                  type="text"
                  placeholder="Es. 10 reps"
                  value={repsOrDistInput}
                  onFocus={e => e.currentTarget.select()}
                  onChange={e => setRepsOrDistInput(e.target.value)}
                  className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1 text-xs text-white focus:outline-none focus:border-orange-500"
                />
              </div>

              <div>
                <label className="block text-[10px] text-zinc-400 mb-0.5">
                  Carico (kg)
                </label>
                <EditableNumberInput
                  min={0}
                  max={METRIC_LIMITS.METCON_WEIGHT_KG_MAX}
                  allowDecimal={true}
                  allowEmptyZero={true}
                  placeholder="Opzionale"
                  value={weightKgInput}
                  onChange={val => setWeightKgInput(val)}
                  ariaLabel="Carico nuovo movimento"
                  className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1 text-xs font-mono text-white focus:outline-none focus:border-orange-500"
                />
              </div>

              <div>
                <label className="block text-[10px] text-zinc-400 mb-0.5">
                  Calorie (kcal)
                </label>
                <EditableNumberInput
                  min={0}
                  max={METRIC_LIMITS.CALORIES_MAX}
                  allowEmptyZero={true}
                  placeholder="Per bike/row"
                  value={caloriesInput}
                  onChange={val => setCaloriesInput(val)}
                  ariaLabel="Calorie nuovo movimento"
                  className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1 text-xs font-mono text-white focus:outline-none focus:border-orange-500"
                />
              </div>

              <div>
                <label className="block text-[10px] text-zinc-400 mb-0.5">
                  Distanza (m)
                </label>
                <EditableNumberInput
                  min={0}
                  max={METRIC_LIMITS.DISTANCE_METERS_MAX}
                  allowEmptyZero={true}
                  placeholder="Es. 250m"
                  value={distanceInput}
                  onChange={val => setDistanceInput(val)}
                  ariaLabel="Distanza nuovo movimento"
                  className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1 text-xs font-mono text-white focus:outline-none focus:border-orange-500"
                />
              </div>
            </div>

            <button
              type="button"
              disabled={!activeVariantId || type === 'interval'}
              onClick={handleAddMovement}
              className="w-full min-h-[44px] py-2 bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-bold text-zinc-200 rounded-xl flex items-center justify-center gap-1.5 border border-zinc-700"
            >
              <Plus className="w-3.5 h-3.5 text-orange-400" />
              Aggiungi Movimento al Metcon
            </button>
          </div>
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-zinc-800 flex gap-2 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 min-h-[44px] py-3 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 rounded-xl text-xs font-bold transition-colors"
          >
            Annulla
          </button>
          <button
            type="button"
            onClick={handleApply}
            disabled={
              (type === 'emom' && (!emomTimingState || !emomTimingState.ok)) ||
              (type === 'tabata' && (!tabataTimingState || !tabataTimingState.ok)) ||
              (type === 'interval' && (!intervalPlanState || !intervalPlanState.ok))
            }
            className="flex-1 min-h-[44px] py-3 bg-orange-500 hover:bg-orange-400 disabled:opacity-40 disabled:cursor-not-allowed text-zinc-950 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 shadow-lg shadow-orange-500/20 transition-colors"
          >
            <Check className="w-4 h-4 stroke-[3]" />
            Applica alla Seduta
          </button>
        </div>

      <MetconInventoryModal
        isOpen={isOpen && showInventoryModal}
        onClose={() => setShowInventoryModal(false)}
      />
    </ModalShell>
  );
};
