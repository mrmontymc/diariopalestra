import React, { useState, useEffect, useId, useMemo, useRef } from 'react';
import {
  WorkoutRoutine,
  SuperSetPair,
  RoutineStandaloneBlock,
  MetconMovementItem,
  ExerciseVariant,
  MetconConfig,
  MetconEquipmentToken,
  MetconEnvironmentRequirement,
  MetconInventoryAvailabilityState,
  MetconInventoryPresetId,
  MetconEligibilityRestriction,
  MetconExerciseMetadata,
  MetconPrescriptionRange,
  MovementPattern,
  MuscleGroup
} from '../types/workout';
import { isVariantArchived } from '../utils/exerciseSemantics';
import { useWorkout } from '../context/WorkoutContext';
import { useToast } from '../context/ToastContext';
import {
  AnyGeneratedMetcon,
  generateRandomMetcon,
  isIntervalGeneratedMetcon,
  toMetconConfig
} from '../utils/metconGenerator';
import { analyzeMetconContext } from '../utils/metconContextAnalyzer';
import {
  formatMetconGenerationFeedback,
  type MetconGeneratorStatus
} from '../utils/metconFeedback';
import { normalizeMetconUserInventory } from '../utils/metconInventory';
import {
  buildMetconMovementSemanticSnapshot,
  buildUnresolvedMetconMovementSnapshot,
  classifyMetconMovementSemanticSnapshot
} from '../utils/metconSemanticSnapshot';
import {
  ALL_CROSSFIT_WODS,
  NAVY_SEAL_WORKOUTS,
  isBodyweightWod,
  toNavySealMetconConfig
} from '../data/navySealWorkouts';
import { STANDARD_PROGRAM_TEMPLATES, DAY_OPTIONS } from '../data/programTemplates';
import { EditableNumberInput } from './EditableNumberInput';
import { ExercisePickerModal, StandaloneSetsPreset } from './ExercisePickerModal';
import { ExerciseFormModal, ExerciseFormPayload } from './ExerciseFormModal';
import { ModalCloseButton, ModalShell } from './ui/ModalShell';
import { ConfirmDialog } from './ui/ConfirmDialog';
import { MetconInventoryModal } from './MetconInventoryModal';
import {
  MetconGenerationDiagnosticsBanner,
  MetconGenerationOptionsPanel
} from './MetconGenerationOptionsPanel';
import {
  areMetconGenerationOptionsSnapshotsEqual,
  createDefaultMetconUiOptions,
  createMetconGenerationOptionsSnapshot,
  extractMetconUiDiagnostics,
  type MetconGenerationOptionsSnapshot,
  type MetconGenerationUiOptions,
  type MetconUiDiagnosticsState
} from '../utils/metconUiOptions';
import { METRIC_LIMITS } from '../utils/numericInputRules';
import {
  TABATA_CYCLE_SEC,
  TABATA_DEFAULT_ROUNDS,
  formatEmomDurationLabel,
  parsePrescribedSecondsValue,
  resolveEffectiveEmomMode,
  syncMovementWeightInRepsText,
  tryComputeEmomTiming
} from '../utils/metconTiming';
import { buildIntervalExecutionPlan } from '../utils/intervalEngine';
import type { MetconIntervalSequenceSpec } from '../types/metconDomain';
import {
  Save,
  Trash2,
  Plus,
  ArrowUp,
  ArrowDown,
  Dumbbell,
  Layers,
  Activity,
  CheckCircle2,
  Flame,
  Dices,
  Shield,
  Copy,
  Coffee,
  Trophy,
  AlertTriangle,
  AlertCircle,
  Archive,
  RotateCcw
} from 'lucide-react';

interface RoutineEditorModalProps {
  routine: WorkoutRoutine;
  isOpen: boolean;
  onClose: () => void;
}

type PendingCreateTarget =
  | { placement: 'standalone_block' }
  | { placement: 'replace_standalone'; blockId: string }
  | { placement: 'new_pair' }
  | { placement: 'existing_pair_primary'; targetPairId: string }
  | { placement: 'existing_pair_secondary'; targetPairId: string };

interface RoutineInventoryContextSnapshot {
  readonly availabilityState: MetconInventoryAvailabilityState;
  readonly availableEquipment: readonly MetconEquipmentToken[] | null;
  readonly availableEnvironment: readonly MetconEnvironmentRequirement[] | null;
  readonly presetId: MetconInventoryPresetId | null;
  readonly isCustomized: boolean;
  readonly hadInvalidFields: boolean;
  readonly invalidEquipmentTokens: readonly string[];
  readonly invalidEnvironmentTokens: readonly string[];
}

interface RoutineExerciseSlotContextSnapshot {
  readonly variantId: string | null | undefined;
  readonly targetSets: number | null | undefined;
  readonly targetRepsNum: number | null | undefined;
}

interface RoutineSuperSetContextSnapshot {
  readonly targetRounds: number | null | undefined;
  readonly primary: RoutineExerciseSlotContextSnapshot | null;
  readonly secondary: RoutineExerciseSlotContextSnapshot | null;
}

interface RoutineCardioContextSnapshot {
  readonly equipment: string | null;
  readonly durationMin: number | null | undefined;
  readonly distanceMeters: number | null | undefined;
  readonly caloriesKcal: number | null | undefined;
}

interface RoutineMetconMetadataSnapshot {
  readonly jointImpact: MetconExerciseMetadata['jointImpact'];
  readonly lumbarLoad: MetconExerciseMetadata['lumbarLoad'];
  readonly axialLoad: MetconExerciseMetadata['axialLoad'];
  readonly technicalComplexity: MetconExerciseMetadata['technicalComplexity'];
  readonly eligibility: MetconExerciseMetadata['eligibility'];
  readonly eligibilityRestrictions: readonly MetconEligibilityRestriction[] | undefined;
  readonly allowedFormats: readonly import('../types/workout').LegacyMetconProtocolType[] | undefined;
  readonly prescriptions: readonly Readonly<MetconPrescriptionRange>[] | undefined;
  readonly loadMode: MetconExerciseMetadata['loadMode'] | undefined;
  readonly equipmentRequirements: readonly (readonly MetconEquipmentToken[])[] | undefined;
  readonly environmentRequirements: readonly MetconEnvironmentRequirement[] | undefined;
  readonly redundancyGroup: string | undefined;
}

interface RoutineVariantContextSnapshot {
  readonly id: string;
  readonly category: ExerciseVariant['category'];
  readonly muscleGroup: MuscleGroup;
  readonly equipment: ExerciseVariant['equipment'];
  readonly defaultUnit: ExerciseVariant['defaultUnit'];
  readonly isArchived: boolean | undefined;
  readonly primaryPattern: MovementPattern | undefined;
  readonly secondaryPatterns: readonly MovementPattern[] | undefined;
  readonly secondaryMuscles: readonly MuscleGroup[] | undefined;
  readonly metconMetadata: RoutineMetconMetadataSnapshot | undefined;
}

export interface RoutineMetconContextSnapshot {
  readonly options: MetconGenerationOptionsSnapshot;
  readonly inventory: RoutineInventoryContextSnapshot;
  readonly playedVolleyballFriday: boolean;
  readonly superSets: readonly RoutineSuperSetContextSnapshot[];
  readonly standaloneExercises: readonly RoutineExerciseSlotContextSnapshot[];
  readonly cardio: RoutineCardioContextSnapshot | null;
  readonly variants: readonly RoutineVariantContextSnapshot[];
}

function normalizeOptionalFiniteNumber(value: unknown): number | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value === 0 ? 0 : value;
  }
  return undefined;
}

function normalizeOptionalVariantId(value: unknown): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value === 'string') return value.trim();
  return undefined;
}

function normalizeTrimmedStringOrNull(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function sortUniqueStrings<T extends string>(items: readonly T[]): readonly T[] {
  return Object.freeze(Array.from(new Set(items)).sort((a, b) => a.localeCompare(b)));
}

function stringArraysEqual(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (!Object.is(a[i], b[i])) return false;
  }
  return true;
}

function optionalStringArraysEqual(
  a: readonly string[] | null | undefined,
  b: readonly string[] | null | undefined
): boolean {
  if (a === undefined || b === undefined) return a === b;
  if (a === null || b === null) return a === b;
  return stringArraysEqual(a, b);
}

function createNormalizedInventorySnapshot(inventory: unknown): RoutineInventoryContextSnapshot {
  const norm = normalizeMetconUserInventory(inventory);
  return Object.freeze({
    availabilityState: norm.inventory.availabilityState,
    availableEquipment:
      norm.inventory.availableEquipment !== null
        ? sortUniqueStrings(norm.inventory.availableEquipment)
        : null,
    availableEnvironment:
      norm.inventory.availableEnvironment !== null
        ? sortUniqueStrings(norm.inventory.availableEnvironment)
        : null,
    presetId: norm.inventory.presetId,
    isCustomized: norm.inventory.isCustomized,
    hadInvalidFields: norm.hadInvalidFields,
    invalidEquipmentTokens: sortUniqueStrings(norm.invalidEquipmentTokens),
    invalidEnvironmentTokens: sortUniqueStrings(norm.invalidEnvironmentTokens)
  });
}

function createExerciseSlotSnapshot(slot: {
  variantId?: unknown;
  targetSets?: unknown;
  targetRepsNum?: unknown;
}): RoutineExerciseSlotContextSnapshot {
  return Object.freeze({
    variantId: normalizeOptionalVariantId(slot.variantId),
    targetSets: normalizeOptionalFiniteNumber(slot.targetSets),
    targetRepsNum: normalizeOptionalFiniteNumber(slot.targetRepsNum)
  });
}

function createSuperSetSnapshot(pair: SuperSetPair): RoutineSuperSetContextSnapshot {
  return Object.freeze({
    targetRounds: normalizeOptionalFiniteNumber(pair.targetRounds),
    primary: pair.primary ? createExerciseSlotSnapshot(pair.primary) : null,
    secondary: pair.secondary ? createExerciseSlotSnapshot(pair.secondary) : null
  });
}

function createCardioSnapshot(
  cardio: WorkoutRoutine['cardio']
): RoutineCardioContextSnapshot | null {
  if (!cardio) return null;
  return Object.freeze({
    equipment: normalizeTrimmedStringOrNull(cardio.equipment),
    durationMin: normalizeOptionalFiniteNumber(cardio.durationMin),
    distanceMeters: normalizeOptionalFiniteNumber(cardio.distanceMeters),
    caloriesKcal: normalizeOptionalFiniteNumber(cardio.caloriesKcal)
  });
}

function createMetconMetadataSnapshot(
  metadata: MetconExerciseMetadata | undefined
): RoutineMetconMetadataSnapshot | undefined {
  if (!metadata) return undefined;
  const prescriptions = Array.isArray(metadata.prescriptions)
    ? Object.freeze(
        [...metadata.prescriptions]
          .map(p =>
            Object.freeze({
              unit: p.unit,
              min: p.min === 0 ? 0 : p.min,
              max: p.max === 0 ? 0 : p.max
            })
          )
          .sort((a, b) => {
            const unitCmp = a.unit.localeCompare(b.unit);
            if (unitCmp !== 0) return unitCmp;
            if (a.min !== b.min) return a.min - b.min;
            return a.max - b.max;
          })
      )
    : undefined;
  const equipmentRequirements = Array.isArray(metadata.equipmentRequirements)
    ? Object.freeze(
        metadata.equipmentRequirements
          .map(group => sortUniqueStrings(group))
          .sort((a, b) => a.join('|').localeCompare(b.join('|')))
      )
    : undefined;

  return Object.freeze({
    jointImpact: metadata.jointImpact,
    lumbarLoad: metadata.lumbarLoad,
    axialLoad: metadata.axialLoad,
    technicalComplexity: metadata.technicalComplexity,
    eligibility: metadata.eligibility,
    eligibilityRestrictions: Array.isArray(metadata.eligibilityRestrictions)
      ? sortUniqueStrings(metadata.eligibilityRestrictions)
      : undefined,
    allowedFormats: Array.isArray(metadata.allowedFormats)
      ? sortUniqueStrings(metadata.allowedFormats)
      : undefined,
    prescriptions,
    loadMode: metadata.loadMode,
    equipmentRequirements,
    environmentRequirements: Array.isArray(metadata.environmentRequirements)
      ? sortUniqueStrings(metadata.environmentRequirements)
      : undefined,
    redundancyGroup: metadata.redundancyGroup
  });
}

function createCatalogVariantsSnapshot(
  variants: readonly ExerciseVariant[]
): readonly RoutineVariantContextSnapshot[] {
  return Object.freeze(
    variants
      .filter(v => v && typeof v.id === 'string' && v.id.trim().length > 0)
      .map(v =>
        Object.freeze({
          id: v.id.trim(),
          category: v.category,
          muscleGroup: v.muscleGroup,
          equipment: v.equipment,
          defaultUnit: v.defaultUnit,
          isArchived: v.isArchived,
          primaryPattern: v.primaryPattern,
          secondaryPatterns: Array.isArray(v.secondaryPatterns)
            ? sortUniqueStrings(v.secondaryPatterns)
            : undefined,
          secondaryMuscles: Array.isArray(v.secondaryMuscles)
            ? sortUniqueStrings(v.secondaryMuscles)
            : undefined,
          metconMetadata: createMetconMetadataSnapshot(v.metconMetadata)
        })
      )
      .sort((a, b) => a.id.localeCompare(b.id))
  );
}

export function createRoutineMetconContextSnapshot(params: {
  routine: WorkoutRoutine;
  genOptions: MetconGenerationUiOptions;
  inventory: unknown;
  playedVolleyballFriday: boolean;
  variants: readonly ExerciseVariant[];
}): RoutineMetconContextSnapshot {
  const { routine, genOptions, inventory, playedVolleyballFriday, variants } = params;
  return Object.freeze({
    options: createMetconGenerationOptionsSnapshot({
      profileId: genOptions.profileId,
      intensity: genOptions.intensity,
      userLevel: genOptions.userLevel
    }),
    inventory: createNormalizedInventorySnapshot(inventory),
    playedVolleyballFriday: Boolean(playedVolleyballFriday),
    superSets: Object.freeze(
      (routine.superSets ?? [])
        .filter((pair): pair is SuperSetPair => pair != null)
        .map(createSuperSetSnapshot)
    ),
    standaloneExercises: Object.freeze(
      (routine.standaloneExercises ?? [])
        .filter((block): block is RoutineStandaloneBlock => block != null)
        .map(createExerciseSlotSnapshot)
    ),
    cardio: createCardioSnapshot(routine.cardio),
    variants: createCatalogVariantsSnapshot(variants)
  });
}

function areExerciseSlotsEqual(
  a: RoutineExerciseSlotContextSnapshot | null,
  b: RoutineExerciseSlotContextSnapshot | null
): boolean {
  if (a === b) return true;
  if (a === null || b === null) return false;
  return (
    Object.is(a.variantId, b.variantId) &&
    Object.is(a.targetSets, b.targetSets) &&
    Object.is(a.targetRepsNum, b.targetRepsNum)
  );
}

function areSuperSetsEqual(
  a: readonly RoutineSuperSetContextSnapshot[],
  b: readonly RoutineSuperSetContextSnapshot[]
): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (
      !Object.is(a[i].targetRounds, b[i].targetRounds) ||
      !areExerciseSlotsEqual(a[i].primary, b[i].primary) ||
      !areExerciseSlotsEqual(a[i].secondary, b[i].secondary)
    ) {
      return false;
    }
  }
  return true;
}

function areStandaloneListsEqual(
  a: readonly RoutineExerciseSlotContextSnapshot[],
  b: readonly RoutineExerciseSlotContextSnapshot[]
): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (!areExerciseSlotsEqual(a[i], b[i])) return false;
  }
  return true;
}

function areCardioSnapshotsEqual(
  a: RoutineCardioContextSnapshot | null,
  b: RoutineCardioContextSnapshot | null
): boolean {
  if (a === b) return true;
  if (a === null || b === null) return false;
  return (
    Object.is(a.equipment, b.equipment) &&
    Object.is(a.durationMin, b.durationMin) &&
    Object.is(a.distanceMeters, b.distanceMeters) &&
    Object.is(a.caloriesKcal, b.caloriesKcal)
  );
}

function areInventorySnapshotsEqual(
  a: RoutineInventoryContextSnapshot,
  b: RoutineInventoryContextSnapshot
): boolean {
  return (
    Object.is(a.availabilityState, b.availabilityState) &&
    optionalStringArraysEqual(a.availableEquipment, b.availableEquipment) &&
    optionalStringArraysEqual(a.availableEnvironment, b.availableEnvironment) &&
    Object.is(a.presetId, b.presetId) &&
    Object.is(a.isCustomized, b.isCustomized) &&
    Object.is(a.hadInvalidFields, b.hadInvalidFields) &&
    stringArraysEqual(a.invalidEquipmentTokens, b.invalidEquipmentTokens) &&
    stringArraysEqual(a.invalidEnvironmentTokens, b.invalidEnvironmentTokens)
  );
}

function areMetconMetadataSnapshotsEqual(
  a: RoutineMetconMetadataSnapshot | undefined,
  b: RoutineMetconMetadataSnapshot | undefined
): boolean {
  if (a === b) return true;
  if (a === undefined || b === undefined) return false;
  if (
    !Object.is(a.jointImpact, b.jointImpact) ||
    !Object.is(a.lumbarLoad, b.lumbarLoad) ||
    !Object.is(a.axialLoad, b.axialLoad) ||
    !Object.is(a.technicalComplexity, b.technicalComplexity) ||
    !Object.is(a.eligibility, b.eligibility) ||
    !Object.is(a.loadMode, b.loadMode) ||
    !Object.is(a.redundancyGroup, b.redundancyGroup) ||
    !optionalStringArraysEqual(a.eligibilityRestrictions, b.eligibilityRestrictions) ||
    !optionalStringArraysEqual(a.allowedFormats, b.allowedFormats) ||
    !optionalStringArraysEqual(a.environmentRequirements, b.environmentRequirements)
  ) {
    return false;
  }

  if (a.prescriptions === undefined || b.prescriptions === undefined) {
    if (a.prescriptions !== b.prescriptions) return false;
  } else {
    if (a.prescriptions.length !== b.prescriptions.length) return false;
    for (let i = 0; i < a.prescriptions.length; i += 1) {
      if (
        !Object.is(a.prescriptions[i].unit, b.prescriptions[i].unit) ||
        !Object.is(a.prescriptions[i].min, b.prescriptions[i].min) ||
        !Object.is(a.prescriptions[i].max, b.prescriptions[i].max)
      ) {
        return false;
      }
    }
  }

  if (a.equipmentRequirements === undefined || b.equipmentRequirements === undefined) {
    if (a.equipmentRequirements !== b.equipmentRequirements) return false;
  } else {
    if (a.equipmentRequirements.length !== b.equipmentRequirements.length) return false;
    for (let i = 0; i < a.equipmentRequirements.length; i += 1) {
      if (!stringArraysEqual(a.equipmentRequirements[i], b.equipmentRequirements[i])) {
        return false;
      }
    }
  }

  return true;
}

function areCatalogVariantsSnapshotsEqual(
  a: readonly RoutineVariantContextSnapshot[],
  b: readonly RoutineVariantContextSnapshot[]
): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (
      !Object.is(a[i].id, b[i].id) ||
      !Object.is(a[i].category, b[i].category) ||
      !Object.is(a[i].muscleGroup, b[i].muscleGroup) ||
      !Object.is(a[i].equipment, b[i].equipment) ||
      !Object.is(a[i].defaultUnit, b[i].defaultUnit) ||
      !Object.is(a[i].isArchived, b[i].isArchived) ||
      !Object.is(a[i].primaryPattern, b[i].primaryPattern) ||
      !optionalStringArraysEqual(a[i].secondaryPatterns, b[i].secondaryPatterns) ||
      !optionalStringArraysEqual(a[i].secondaryMuscles, b[i].secondaryMuscles) ||
      !areMetconMetadataSnapshotsEqual(a[i].metconMetadata, b[i].metconMetadata)
    ) {
      return false;
    }
  }
  return true;
}

export function areRoutineMetconContextSnapshotsEqual(
  a: RoutineMetconContextSnapshot,
  b: RoutineMetconContextSnapshot
): boolean {
  return (
    areMetconGenerationOptionsSnapshotsEqual(a.options, b.options) &&
    areInventorySnapshotsEqual(a.inventory, b.inventory) &&
    Object.is(a.playedVolleyballFriday, b.playedVolleyballFriday) &&
    areSuperSetsEqual(a.superSets, b.superSets) &&
    areStandaloneListsEqual(a.standaloneExercises, b.standaloneExercises) &&
    areCardioSnapshotsEqual(a.cardio, b.cardio) &&
    areCatalogVariantsSnapshotsEqual(a.variants, b.variants)
  );
}

function normalizeOptionalPositiveMetric(value: number | undefined): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined;
}

export function hasStructuralMetconMovementChange(
  prevMov: MetconMovementItem,
  nextMov: MetconMovementItem
): boolean {
  return (
    !Object.is(prevMov.variantId, nextMov.variantId) ||
    !Object.is(prevMov.name, nextMov.name) ||
    !Object.is(prevMov.repsOrDist, nextMov.repsOrDist) ||
    !Object.is(prevMov.prescriptionUnit, nextMov.prescriptionUnit) ||
    !Object.is(prevMov.repsNum, nextMov.repsNum) ||
    !Object.is(prevMov.durationSec, nextMov.durationSec) ||
    !Object.is(
      normalizeOptionalPositiveMetric(prevMov.weightKg),
      normalizeOptionalPositiveMetric(nextMov.weightKg)
    ) ||
    !Object.is(
      normalizeOptionalPositiveMetric(prevMov.caloriesKcal),
      normalizeOptionalPositiveMetric(nextMov.caloriesKcal)
    ) ||
    !Object.is(
      normalizeOptionalPositiveMetric(prevMov.distanceMeters),
      normalizeOptionalPositiveMetric(nextMov.distanceMeters)
    )
  );
}

export function areIntervalSequencesEqual(
  a?: MetconIntervalSequenceSpec,
  b?: MetconIntervalSequenceSpec
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  if (
    a.repeatMode !== b.repeatMode ||
    !Object.is(a.rounds, b.rounds) ||
    a.restMode !== b.restMode ||
    !Object.is(a.restAfterSequenceSec, b.restAfterSequenceSec) ||
    !Object.is(a.restBetweenRoundsSec, b.restBetweenRoundsSec) ||
    !Object.is(a.includeFinalRest, b.includeFinalRest) ||
    a.stations.length !== b.stations.length
  ) {
    return false;
  }

  for (let i = 0; i < a.stations.length; i += 1) {
    const stA = a.stations[i];
    const stB = b.stations[i];
    if (
      stA.id !== stB.id ||
      !Object.is(stA.order, stB.order) ||
      !Object.is(stA.label, stB.label) ||
      !Object.is(stA.rounds, stB.rounds) ||
      stA.completionTrigger !== stB.completionTrigger ||
      !Object.is(
        stA.completionTrigger === 'duration' ? stA.workSec : undefined,
        stB.completionTrigger === 'duration' ? stB.workSec : undefined
      ) ||
      !Object.is(stA.restAfterSec, stB.restAfterSec) ||
      stA.movements.length !== stB.movements.length
    ) {
      return false;
    }
    for (let j = 0; j < stA.movements.length; j += 1) {
      if (hasStructuralMetconMovementChange(stA.movements[j], stB.movements[j])) {
        return false;
      }
    }
  }

  return true;
}

export function hasStructuralMetconConfigChange(
  prevMc: MetconConfig,
  nextMc: MetconConfig
): boolean {
  if (
    !Object.is(prevMc.type, nextMc.type) ||
    !Object.is(prevMc.durationSec, nextMc.durationSec) ||
    !Object.is(
      normalizeOptionalPositiveMetric(prevMc.timeCapSec),
      normalizeOptionalPositiveMetric(nextMc.timeCapSec)
    ) ||
    !Object.is(
      normalizeOptionalPositiveMetric(prevMc.targetRounds),
      normalizeOptionalPositiveMetric(nextMc.targetRounds)
    ) ||
    !Object.is(
      normalizeOptionalPositiveMetric(prevMc.emomIntervalSec),
      normalizeOptionalPositiveMetric(nextMc.emomIntervalSec)
    ) ||
    !Object.is(prevMc.emomMode, nextMc.emomMode) ||
    !areIntervalSequencesEqual(prevMc.intervalSequence, nextMc.intervalSequence)
  ) {
    return true;
  }

  if (prevMc.movements.length !== nextMc.movements.length) {
    return true;
  }

  for (let i = 0; i < prevMc.movements.length; i += 1) {
    if (hasStructuralMetconMovementChange(prevMc.movements[i], nextMc.movements[i])) {
      return true;
    }
  }

  return false;
}

export function computeNextRoutineMetconForTypeChange(
  prevMc: MetconConfig,
  nextType: MetconConfig['type']
): MetconConfig {
  if (nextType === prevMc.type) {
    return prevMc;
  }
  const { intervalSequence: _removedIntervalSequence, ...restPrev } = prevMc;
  if (nextType === 'interval') {
    if (!prevMc.intervalSequence) {
      return prevMc;
    }
    return {
      ...prevMc,
      type: 'interval',
      emomIntervalSec: undefined,
      emomMode: undefined
    };
  }
  if (nextType === 'free') {
    return {
      ...restPrev,
      type: 'free',
      durationSec: 0,
      timeCapSec: undefined,
      targetRounds: undefined,
      emomIntervalSec: undefined,
      emomMode: undefined
    };
  }
  if (nextType === 'tabata') {
    const rounds =
      prevMc.type === 'tabata' &&
      prevMc.targetRounds &&
      prevMc.targetRounds >= 1
        ? prevMc.targetRounds
        : TABATA_DEFAULT_ROUNDS;
    const totalSec = rounds * TABATA_CYCLE_SEC;
    return {
      ...restPrev,
      type: 'tabata',
      targetRounds: rounds,
      durationSec: totalSec,
      timeCapSec: totalSec,
      emomIntervalSec: undefined,
      emomMode: undefined
    };
  }
  if (nextType === 'for_time') {
    const existingCap =
      prevMc.type === 'for_time' &&
      prevMc.timeCapSec &&
      prevMc.timeCapSec > 0
        ? prevMc.timeCapSec
        : undefined;
    return {
      ...restPrev,
      type: 'for_time',
      timeCapSec: existingCap,
      durationSec: existingCap ?? 0,
      targetRounds:
        prevMc.targetRounds && prevMc.targetRounds >= 1
          ? prevMc.targetRounds
          : 3,
      emomIntervalSec: undefined,
      emomMode: undefined
    };
  }
  if (nextType === 'rounds_cap') {
    const capSec =
      prevMc.timeCapSec && prevMc.timeCapSec > 0
        ? prevMc.timeCapSec
        : 600;
    return {
      ...restPrev,
      type: 'rounds_cap',
      timeCapSec: capSec,
      durationSec: capSec,
      targetRounds:
        prevMc.type === 'rounds_cap' ? prevMc.targetRounds : undefined,
      emomIntervalSec: undefined,
      emomMode: undefined
    };
  }
  if (nextType === 'amrap') {
    const capSec =
      prevMc.timeCapSec && prevMc.timeCapSec > 0
        ? prevMc.timeCapSec
        : 480;
    return {
      ...restPrev,
      type: 'amrap',
      timeCapSec: capSec,
      durationSec: capSec,
      targetRounds: undefined,
      emomIntervalSec: undefined,
      emomMode: undefined
    };
  }
  const nextEmom: MetconConfig = {
    ...restPrev,
    type: 'emom',
    targetRounds:
      prevMc.targetRounds && prevMc.targetRounds >= 1
        ? prevMc.targetRounds
        : 3,
    emomIntervalSec: prevMc.type === 'emom' ? prevMc.emomIntervalSec : undefined,
    emomMode: prevMc.type === 'emom' ? prevMc.emomMode : undefined
  };
  return syncRoutineEmomTiming(nextEmom);
}

function syncRoutineEmomTiming(mc: MetconConfig): MetconConfig {
  if (mc.type !== 'emom') return mc;
  const computed = tryComputeEmomTiming({
    movementsCount: mc.movements.length,
    targetRounds: mc.targetRounds ?? 3,
    emomIntervalSec: mc.emomIntervalSec,
    emomMode: mc.emomMode
  });
  if (!computed.ok) return mc;
  return {
    ...mc,
    durationSec: computed.value.totalDurationSec,
    timeCapSec: computed.value.totalDurationSec
  };
}

export const RoutineEditorModal: React.FC<RoutineEditorModalProps> = ({
  routine,
  isOpen,
  onClose
}) => {
  const titleId = useId();
  const {
    updateRoutine,
    deleteRoutine,
    variants,
    variantWeights,
    userProfile,
    prsResetAt,
    addVariant,
    restoreVariant,
    routines,
    metconInventory,
    playedVolleyballFriday
  } = useWorkout();
  const { showToast } = useToast();
  const [editedRoutine, setEditedRoutine] = useState<WorkoutRoutine>(() => ({ ...routine }));
  const [editorTab, setEditorTab] = useState<'structure' | 'metcon' | 'cardio'>('structure');
  const [showTemplateReplacePicker, setShowTemplateReplacePicker] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [wodFilter, setWodFilter] = useState<'all' | 'corpo_libero'>('all');
  const [selectedSealWodId, setSelectedSealWodId] = useState<string>(ALL_CROSSFIT_WODS[0].id);
  const [showInventoryModal, setShowInventoryModal] = useState(false);
  const [metconFeedbackStatus, setMetconFeedbackStatus] =
    useState<MetconGeneratorStatus | null>(null);
  const [metconGenOptions, setMetconGenOptions] = useState<MetconGenerationUiOptions>(() =>
    createDefaultMetconUiOptions()
  );
  const [metconUiDiagnostics, setMetconUiDiagnostics] =
    useState<MetconUiDiagnosticsState | null>(null);
  const [metconContextSnapshot, setMetconContextSnapshot] =
    useState<RoutineMetconContextSnapshot | null>(null);
  const [metconProposalRevision, setMetconProposalRevision] = useState<number>(0);
  const prevMetconInventoryRef = useRef(metconInventory);
  const [exercisePickerTarget, setExercisePickerTarget] = useState<{
    isOpen: boolean;
    targetType: 'add_standalone' | 'replace_standalone' | 'pair_primary' | 'pair_secondary';
    targetId?: string;
    currentVariantId: string;
  }>({
    isOpen: false,
    targetType: 'add_standalone',
    currentVariantId: ''
  });

  // Sync if opening for a different routine or reopening
  useEffect(() => {
    setEditedRoutine({
      ...routine,
      standaloneExercises: routine.standaloneExercises ? [...routine.standaloneExercises] : []
    });
    setEditorTab('structure');
    setShowDeleteConfirm(false);
    setShowTemplateReplacePicker(false);
    setShowInventoryModal(false);
    setMetconFeedbackStatus(null);
    setMetconGenOptions(createDefaultMetconUiOptions());
    setMetconUiDiagnostics(null);
    setMetconContextSnapshot(null);
    setMetconProposalRevision(prev => prev + 1);
  }, [routine, isOpen]);

  useEffect(() => {
    if (prevMetconInventoryRef.current !== metconInventory) {
      prevMetconInventoryRef.current = metconInventory;
      if (
        metconFeedbackStatus !== null &&
        formatMetconGenerationFeedback(metconFeedbackStatus).requiresInventoryConfiguration &&
        metconInventory?.availabilityState === 'specified' &&
        !normalizeMetconUserInventory(metconInventory).hadInvalidFields
      ) {
        setMetconFeedbackStatus(null);
        setBannerState(prev => (prev && prev.tone !== 'success' ? null : prev));
      }
    }
  }, [metconInventory, metconFeedbackStatus]);

  // Shared ExerciseFormModal creation state
  const [createFormState, setCreateFormState] = useState<{
    isOpen: boolean;
    prefillName: string;
    target: PendingCreateTarget | null;
  }>({
    isOpen: false,
    prefillName: '',
    target: null
  });
  type EditorBannerTone = 'success' | 'warning' | 'error';
  const [bannerState, setBannerState] = useState<{
    message: string;
    tone: EditorBannerTone;
  } | null>(null);
  const bannerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearBannerTimer = () => {
    if (bannerTimerRef.current) {
      clearTimeout(bannerTimerRef.current);
      bannerTimerRef.current = null;
    }
  };

  useEffect(() => {
    if (!isOpen) {
      clearBannerTimer();
      setBannerState(null);
    }
  }, [isOpen]);

  useEffect(() => {
    return () => {
      clearBannerTimer();
    };
  }, []);

  const notifyBanner = (msg: string, tone: EditorBannerTone = 'success') => {
    clearBannerTimer();
    setBannerState({ message: msg, tone });
    bannerTimerRef.current = setTimeout(() => {
      bannerTimerRef.current = null;
      setBannerState(null);
    }, 3500);
  };

  const routineIntervalPlanState = useMemo(() => {
    const mc = editedRoutine.metcon;
    if (!mc || mc.type !== 'interval') return null;
    if (!mc.intervalSequence) {
      return {
        ok: false as const,
        errors: ['Sequenza INTERVAL mancante nella configurazione del circuito.'],
      };
    }
    return buildIntervalExecutionPlan(mc.intervalSequence);
  }, [editedRoutine.metcon]);

  const isRoutineIntervalInvalid = Boolean(
    editedRoutine.metcon?.type === 'interval' &&
      routineIntervalPlanState !== null &&
      !routineIntervalPlanState.ok
  );

  const handleSave = () => {
    if (isRoutineIntervalInvalid) {
      notifyBanner('Sequenza INTERVAL non valida: impossibile salvare la scheda.', 'error');
      return;
    }
    updateRoutine(editedRoutine);
    onClose();
  };

  const handleDeleteRoutine = () => {
    deleteRoutine(editedRoutine.id);
    onClose();
  };

  const handleDayChange = (dayKey: WorkoutRoutine['dayKey']) => {
    const dayObj = DAY_OPTIONS.find(d => d.key === dayKey);
    if (!dayObj) return;
    setEditedRoutine(prev => ({
      ...prev,
      dayKey: dayObj.key,
      dayLabel: dayObj.label
    }));
  };

  // --- Template Replacement inside existing routine ---
  const handleLoadStandardFormat = (templateId: string) => {
    const tpl = STANDARD_PROGRAM_TEMPLATES.find(t => t.id === templateId);
    if (!tpl) return;
    const uid = `${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;

    setEditedRoutine(prev => ({
      ...prev,
      title: tpl.name,
      subtitle: tpl.subtitle,
      orderCode: tpl.orderCode,
      description: tpl.description,
      isRestDay: false,
      superSets: tpl.superSets.map((p, idx) => ({
        ...p,
        id: `pair_${uid}_${idx}`,
        primary: { ...p.primary },
        secondary: { ...p.secondary }
      })),
      standaloneExercises: tpl.standaloneExercises.map((ex, idx) => ({
        ...ex,
        id: `standalone_${uid}_${idx}`
      })),
      metcon: tpl.metcon
        ? { ...tpl.metcon, id: `metcon_${uid}`, movements: tpl.metcon.movements.map(m => ({ ...m })) }
        : prev.metcon,
      cardio: tpl.cardio ? { ...tpl.cardio } : prev.cardio,
      rulesNotes: [...tpl.rulesNotes]
    }));

    setShowTemplateReplacePicker(false);
    if (tpl.metcon) {
      setMetconFeedbackStatus(null);
      setMetconUiDiagnostics(null);
      setMetconContextSnapshot(null);
      setMetconProposalRevision(prev => prev + 1);
    }
    notifyBanner(`Struttura "${tpl.name}" caricata! Personalizzala liberamente.`);
  };

  // --- Super Set Handlers ---
  const handlePairUpdate = (pairId: string, updater: (p: SuperSetPair) => SuperSetPair) => {
    setEditedRoutine(prev => ({
      ...prev,
      superSets: prev.superSets.map(p => (p.id === pairId ? updater(p) : p))
    }));
  };

  const movePair = (index: number, direction: 'up' | 'down') => {
    const newPairs = [...editedRoutine.superSets];
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= newPairs.length) return;
    [newPairs[index], newPairs[targetIndex]] = [newPairs[targetIndex], newPairs[index]];
    setEditedRoutine(prev => ({ ...prev, superSets: newPairs }));
  };

  const duplicatePair = (pair: SuperSetPair) => {
    const pairLetters = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
    const nextCode = pairLetters[editedRoutine.superSets.length] || `${editedRoutine.superSets.length + 1}`;
    const copy: SuperSetPair = {
      ...pair,
      id: `pair_${Date.now()}`,
      code: nextCode,
      primary: { ...pair.primary },
      secondary: { ...pair.secondary }
    };
    setEditedRoutine(prev => ({ ...prev, isRestDay: false, superSets: [...prev.superSets, copy] }));
    notifyBanner(`Coppia ${pair.code} duplicata come ${nextCode}`);
  };

  const handleAddNewPair = () => {
    const pairLetters = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
    const nextIdx = editedRoutine.superSets.length;
    const nextCode = pairLetters[nextIdx] || `${nextIdx + 1}`;
    const activeVariants = variants.filter(v => !isVariantArchived(v));
    const pool = activeVariants.length > 0 ? activeVariants : variants;
    const pVar = pool.find(v => v.category === 'fondamentale') || pool[0];
    const sVar = pool.find(v => v.category === 'metabolico' || v.category === 'braccia') || pool[1] || pool[0];

    const newPair: SuperSetPair = {
      id: `pair_${Date.now()}`,
      code: nextCode,
      title: `${pVar.name} + ${sVar.name}`,
      targetRounds: 4,
      restBetweenRoundsSec: 90,
      primary: {
        variantId: pVar.id,
        label: pVar.name,
        targetSets: 4,
        targetReps: '5',
        targetRepsNum: 5,
        type: pVar.category === 'braccia' ? 'braccia' : 'fondamentale'
      },
      secondary: {
        variantId: sVar.id,
        label: sVar.name,
        targetSets: 4,
        targetReps: '10-12',
        targetRepsNum: 10,
        type: 'metabolico'
      }
    };

    setEditedRoutine(prev => ({
      ...prev,
      isRestDay: false,
      superSets: [...prev.superSets, newPair]
    }));
    notifyBanner(`Nuova Super Serie ${nextCode} aggiunta!`);
  };

  // --- Standalone Exercise Blocks Handlers ---
  const standaloneList = editedRoutine.standaloneExercises || [];

  const handleOpenExercisePicker = (
    targetType: 'add_standalone' | 'replace_standalone' | 'pair_primary' | 'pair_secondary',
    currentVariantId = '',
    targetId?: string
  ) => {
    setExercisePickerTarget({
      isOpen: true,
      targetType,
      targetId,
      currentVariantId
    });
  };

  const handlePickedExercise = (
    variantId: string,
    _applyToMaster?: boolean,
    initialSetsPreset?: StandaloneSetsPreset
  ) => {
    const v = variants.find(item => item.id === variantId);
    if (!v || isVariantArchived(v)) return;

    if (exercisePickerTarget.targetType === 'add_standalone') {
      const targetSets =
        typeof initialSetsPreset?.sets === 'number' &&
        Number.isFinite(initialSetsPreset.sets) &&
        initialSetsPreset.sets >= 1
          ? Math.round(initialSetsPreset.sets)
          : 4;
      const defaultRepsNum =
        typeof initialSetsPreset?.reps === 'number' &&
        Number.isFinite(initialSetsPreset.reps) &&
        initialSetsPreset.reps >= 1
          ? Math.round(initialSetsPreset.reps)
          : v.category === 'fondamentale'
          ? 5
          : 10;
      const targetRepsStr = String(defaultRepsNum);

      const newBlock: RoutineStandaloneBlock = {
        id: `standalone_${Date.now()}`,
        variantId: v.id,
        label: v.name,
        targetSets,
        targetReps: targetRepsStr,
        targetRepsNum: defaultRepsNum,
        restBetweenSetsSec: v.category === 'fondamentale' ? 120 : 90,
        category: v.category
      };
      setEditedRoutine(prev => ({
        ...prev,
        isRestDay: false,
        standaloneExercises: [...(prev.standaloneExercises || []), newBlock]
      }));
      notifyBanner(`"${v.name}" aggiunto come esercizio singolo!`);
    } else if (exercisePickerTarget.targetType === 'replace_standalone' && exercisePickerTarget.targetId) {
      handleUpdateStandaloneBlock(exercisePickerTarget.targetId, b => ({
        ...b,
        variantId: v.id,
        label: v.name,
        category: v.category
      }));
    } else if (exercisePickerTarget.targetType === 'pair_primary' && exercisePickerTarget.targetId) {
      handlePairUpdate(exercisePickerTarget.targetId, p => ({
        ...p,
        primary: { ...p.primary, variantId: v.id, label: v.name }
      }));
    } else if (exercisePickerTarget.targetType === 'pair_secondary' && exercisePickerTarget.targetId) {
      handlePairUpdate(exercisePickerTarget.targetId, p => ({
        ...p,
        secondary: { ...p.secondary, variantId: v.id, label: v.name }
      }));
    }

    setExercisePickerTarget({
      isOpen: false,
      targetType: 'add_standalone',
      currentVariantId: ''
    });
  };

  const handleUpdateStandaloneBlock = (
    blockId: string,
    updater: (b: RoutineStandaloneBlock) => RoutineStandaloneBlock
  ) => {
    setEditedRoutine(prev => ({
      ...prev,
      standaloneExercises: (prev.standaloneExercises || []).map(b =>
        b.id === blockId ? updater(b) : b
      )
    }));
  };

  const moveStandaloneBlock = (index: number, direction: 'up' | 'down') => {
    const list = [...standaloneList];
    const target = direction === 'up' ? index - 1 : index + 1;
    if (target < 0 || target >= list.length) return;
    [list[index], list[target]] = [list[target], list[index]];
    setEditedRoutine(prev => ({ ...prev, standaloneExercises: list }));
  };

  const removeStandaloneBlock = (blockId: string) => {
    setEditedRoutine(prev => ({
      ...prev,
      standaloneExercises: (prev.standaloneExercises || []).filter(b => b.id !== blockId)
    }));
  };

  // --- Custom Exercise Creation via shared ExerciseFormModal ---
  const openCreateModal = (
    placement: PendingCreateTarget['placement'],
    targetId?: string,
    prefillName = ''
  ) => {
    let target: PendingCreateTarget;
    if (placement === 'new_pair') {
      target = { placement: 'new_pair' };
    } else if (placement === 'existing_pair_primary' && targetId) {
      target = { placement: 'existing_pair_primary', targetPairId: targetId };
    } else if (placement === 'existing_pair_secondary' && targetId) {
      target = { placement: 'existing_pair_secondary', targetPairId: targetId };
    } else if (placement === 'replace_standalone' && targetId) {
      target = { placement: 'replace_standalone', blockId: targetId };
    } else {
      target = { placement: 'standalone_block' };
    }

    setCreateFormState({
      isOpen: true,
      prefillName,
      target
    });
  };

  const getDefaultSlotMetricsForVariant = (variant: ExerciseVariant) => {
    if (variant.defaultUnit === 'secondi') {
      return { targetReps: '45', targetRepsNum: 45 };
    }
    if (
      variant.category === 'cardio' ||
      variant.defaultUnit === 'metri' ||
      variant.defaultUnit === 'calorie'
    ) {
      return { targetReps: '1', targetRepsNum: 1 };
    }
    if (variant.category === 'fondamentale') {
      return { targetReps: '5', targetRepsNum: 5 };
    }
    if (variant.category === 'metabolico' || variant.category === 'braccia') {
      return { targetReps: '10-12', targetRepsNum: 10 };
    }
    return { targetReps: '8-10', targetRepsNum: 8 };
  };

  const handleRestoreArchivedSlotVariant = (variantId: string, variantName: string) => {
    const restored = restoreVariant(variantId);
    if (restored) {
      showToast({
        tone: 'success',
        message: 'Esercizio ripristinato tra quelli disponibili'
      });
      notifyBanner(`"${variantName}" ripristinato nel catalogo.`);
    }
  };

  const handleCreateCustomExerciseSubmit = (payload: ExerciseFormPayload) => {
    const createdVariant = addVariant(payload);
    showToast({ tone: 'success', message: 'Esercizio personalizzato salvato' });
    const defaults = getDefaultSlotMetricsForVariant(createdVariant);
    const target = createFormState.target ?? { placement: 'standalone_block' as const };

    if (target.placement === 'standalone_block') {
      const block: RoutineStandaloneBlock = {
        id: `standalone_${Date.now()}`,
        variantId: createdVariant.id,
        label: createdVariant.name,
        targetSets: 4,
        targetReps: defaults.targetReps,
        targetRepsNum: defaults.targetRepsNum,
        restBetweenSetsSec: createdVariant.category === 'fondamentale' ? 120 : 90,
        category: createdVariant.category
      };
      setEditedRoutine(prev => ({
        ...prev,
        isRestDay: false,
        standaloneExercises: [...(prev.standaloneExercises || []), block]
      }));
      notifyBanner(`"${createdVariant.name}" aggiunto come blocco singolo!`);
    } else if (target.placement === 'replace_standalone') {
      handleUpdateStandaloneBlock(target.blockId, b => ({
        ...b,
        variantId: createdVariant.id,
        label: createdVariant.name,
        category: createdVariant.category
      }));
      notifyBanner(`"${createdVariant.name}" applicato al blocco!`);
    } else if (target.placement === 'new_pair') {
      const pairLetters = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
      const nextCode =
        pairLetters[editedRoutine.superSets.length] || `${editedRoutine.superSets.length + 1}`;
      const isPrimary = createdVariant.category === 'fondamentale';
      const activePool = variants.filter(v => !isVariantArchived(v));
      const pool = activePool.length > 0 ? activePool : variants;
      const companionVar =
        pool.find(v => v.category === (isPrimary ? 'metabolico' : 'fondamentale')) ||
        pool[0] ||
        createdVariant;

      const newPair: SuperSetPair = {
        id: `pair_${Date.now()}`,
        code: nextCode,
        title: isPrimary
          ? `${createdVariant.name} + ${companionVar.name}`
          : `${companionVar.name} + ${createdVariant.name}`,
        targetRounds: 4,
        restBetweenRoundsSec: 90,
        primary: isPrimary
          ? {
              variantId: createdVariant.id,
              label: createdVariant.name,
              targetSets: 4,
              targetReps: defaults.targetReps,
              targetRepsNum: defaults.targetRepsNum,
              type: 'fondamentale'
            }
          : {
              variantId: companionVar.id,
              label: companionVar.name,
              targetSets: 4,
              targetReps: '5',
              targetRepsNum: 5,
              type: 'fondamentale'
            },
        secondary: isPrimary
          ? {
              variantId: companionVar.id,
              label: companionVar.name,
              targetSets: 4,
              targetReps: '10-12',
              targetRepsNum: 10,
              type: 'metabolico'
            }
          : {
              variantId: createdVariant.id,
              label: createdVariant.name,
              targetSets: 4,
              targetReps: defaults.targetReps,
              targetRepsNum: defaults.targetRepsNum,
              type: createdVariant.category === 'braccia' ? 'braccia' : 'metabolico'
            }
      };
      setEditedRoutine(prev => ({
        ...prev,
        isRestDay: false,
        superSets: [...prev.superSets, newPair]
      }));
      notifyBanner(`"${createdVariant.name}" inserito nella nuova Coppia ${nextCode}!`);
    } else if (target.placement === 'existing_pair_primary') {
      handlePairUpdate(target.targetPairId, p => ({
        ...p,
        primary: {
          ...p.primary,
          variantId: createdVariant.id,
          label: createdVariant.name,
          targetReps: defaults.targetReps || p.primary.targetReps,
          targetRepsNum: defaults.targetRepsNum || p.primary.targetRepsNum,
          type: createdVariant.category === 'braccia' ? 'braccia' : 'fondamentale'
        }
      }));
      notifyBanner(`"${createdVariant.name}" inserito come 1° esercizio!`);
    } else if (target.placement === 'existing_pair_secondary') {
      handlePairUpdate(target.targetPairId, p => ({
        ...p,
        secondary: {
          ...p.secondary,
          variantId: createdVariant.id,
          label: createdVariant.name,
          targetReps: defaults.targetReps || p.secondary.targetReps,
          targetRepsNum: defaults.targetRepsNum || p.secondary.targetRepsNum,
          type: createdVariant.category === 'braccia' ? 'braccia' : 'metabolico'
        }
      }));
      notifyBanner(`"${createdVariant.name}" inserito come 2° esercizio!`);
    }

    setCreateFormState({ isOpen: false, prefillName: '', target: null });
    setExercisePickerTarget({
      isOpen: false,
      targetType: 'add_standalone',
      currentVariantId: ''
    });
  };

  // --- Metcon Editing Helpers ---
  const currentContextSnapshot = useMemo(
    () =>
      createRoutineMetconContextSnapshot({
        routine: editedRoutine,
        genOptions: metconGenOptions,
        inventory: metconInventory,
        playedVolleyballFriday,
        variants
      }),
    [
      editedRoutine.superSets,
      editedRoutine.standaloneExercises,
      editedRoutine.cardio,
      metconGenOptions,
      metconInventory,
      playedVolleyballFriday,
      variants
    ]
  );

  const hasStaleGenerationOptions = Boolean(
    editedRoutine.metcon &&
      metconContextSnapshot !== null &&
      !areRoutineMetconContextSnapshotsEqual(metconContextSnapshot, currentContextSnapshot)
  );

  const generateRoutineMetcon = () => {
    const routineWithoutMetcon: WorkoutRoutine = {
      ...editedRoutine,
      metcon: undefined
    };
    const snapshot = createRoutineMetconContextSnapshot({
      routine: routineWithoutMetcon,
      genOptions: metconGenOptions,
      inventory: metconInventory,
      playedVolleyballFriday,
      variants
    });
    const contextAnalysis = analyzeMetconContext(
      {
        mode: 'planned',
        routine: routineWithoutMetcon,
        context: { inventory: metconInventory, playedVolleyballFriday }
      },
      variants
    );
    const result: AnyGeneratedMetcon = generateRandomMetcon({
      mode: 'planned',
      variants,
      inventory: metconInventory,
      contextAnalysis,
      profileId: metconGenOptions.profileId,
      intensity: metconGenOptions.intensity,
      userLevel: metconGenOptions.userLevel
    });
    return { result, snapshot };
  };

  const handleMetconGenerationFailure = (status: MetconGeneratorStatus) => {
    setMetconFeedbackStatus(status);
    setBannerState(null);
  };

  const commitGeneratedMetcon = (
    gen: AnyGeneratedMetcon,
    snapshot: RoutineMetconContextSnapshot,
    options?: { clearWarningBanner?: boolean; successMessage?: string }
  ) => {
    if (isIntervalGeneratedMetcon(gen)) {
      handleMetconGenerationFailure('invalid_options');
      return;
    }
    if (gen.status !== 'complete') {
      handleMetconGenerationFailure(gen.status);
      return;
    }
    setMetconFeedbackStatus(null);
    setMetconUiDiagnostics(extractMetconUiDiagnostics(gen));
    setMetconContextSnapshot(snapshot);
    setMetconProposalRevision(prev => prev + 1);
    if (options?.clearWarningBanner) {
      setBannerState(prev => (prev && prev.tone !== 'success' ? null : prev));
    }
    setEditedRoutine(prev => ({
      ...prev,
      isRestDay: false,
      metcon: toMetconConfig(gen, variants)
    }));
    if (options?.successMessage) {
      notifyBanner(options.successMessage);
    }
  };

  const handleToggleMetcon = (enabled: boolean) => {
    if (enabled && !editedRoutine.metcon) {
      const { result, snapshot } = generateRoutineMetcon();
      commitGeneratedMetcon(result, snapshot, { clearWarningBanner: true });
    } else if (!enabled) {
      setMetconFeedbackStatus(null);
      setMetconUiDiagnostics(null);
      setMetconContextSnapshot(null);
      setMetconProposalRevision(prev => prev + 1);
      setBannerState(prev => (prev && prev.tone !== 'success' ? null : prev));
      setEditedRoutine(prev => ({ ...prev, metcon: undefined }));
    }
  };

  const filteredEditorWods =
    wodFilter === 'corpo_libero'
      ? ALL_CROSSFIT_WODS.filter(isBodyweightWod)
      : ALL_CROSSFIT_WODS;
  const activeEditorWodId = filteredEditorWods.some(w => w.id === selectedSealWodId)
    ? selectedSealWodId
    : filteredEditorWods[0]?.id || '';

  const invalidateMetconDiagnostics = () => {
    if (metconUiDiagnostics === null && metconContextSnapshot === null) {
      return;
    }
    setMetconUiDiagnostics(null);
    setMetconContextSnapshot(null);
    setMetconProposalRevision(prev => prev + 1);
  };

  const updateMetconStructurally = (buildNext: (mc: MetconConfig) => MetconConfig) => {
    const currentMetcon = editedRoutine.metcon;
    if (!currentMetcon) return;
    const computedNext = buildNext(currentMetcon);
    if (!hasStructuralMetconConfigChange(currentMetcon, computedNext)) {
      return;
    }
    invalidateMetconDiagnostics();
    setEditedRoutine(prev => {
      if (!prev.metcon) return prev;
      return {
        ...prev,
        metcon: buildNext(prev.metcon)
      };
    });
  };

  const handleLoadNavySealPreset = () => {
    const wod = ALL_CROSSFIT_WODS.find(w => w.id === activeEditorWodId);
    if (!wod) return;
    setMetconFeedbackStatus(null);
    setMetconUiDiagnostics(null);
    setMetconContextSnapshot(null);
    setMetconProposalRevision(prev => prev + 1);
    setEditedRoutine(prev => ({
      ...prev,
      isRestDay: false,
      metcon: toNavySealMetconConfig(wod, variants)
    }));
    notifyBanner(`Caricato WOD "${wod.name}"!`);
  };

  const computeNextRoutineMetconMovement = (
    m: MetconMovementItem,
    patch: Partial<MetconMovementItem>
  ): MetconMovementItem => {
    const next: MetconMovementItem = { ...m, ...patch };
    if (
      'weightKg' in patch &&
      !('repsOrDist' in patch) &&
      !Object.is(
        normalizeOptionalPositiveMetric(m.weightKg),
        normalizeOptionalPositiveMetric(patch.weightKg)
      )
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

  const handleUpdateMetconMovement = (idx: number, patch: Partial<MetconMovementItem>) => {
    const currentMetcon = editedRoutine.metcon;
    if (!currentMetcon || currentMetcon.type === 'interval') return;
    const prevMov = currentMetcon.movements[idx];
    if (!prevMov) return;
    const computedNext = computeNextRoutineMetconMovement(prevMov, patch);
    if (!hasStructuralMetconMovementChange(prevMov, computedNext)) {
      return;
    }
    invalidateMetconDiagnostics();
    setEditedRoutine(prev => {
      if (!prev.metcon || prev.metcon.type === 'interval') return prev;
      const movements = prev.metcon.movements.map((m, i) =>
        i !== idx ? m : computeNextRoutineMetconMovement(m, patch)
      );
      return { ...prev, metcon: { ...prev.metcon, movements } };
    });
  };

  const handleAddMetconMovement = () => {
    if (!editedRoutine.metcon || editedRoutine.metcon.type === 'interval') return;
    invalidateMetconDiagnostics();
    setEditedRoutine(prev => {
      if (!prev.metcon || prev.metcon.type === 'interval') return prev;
      return {
        ...prev,
        metcon: syncRoutineEmomTiming({
          ...prev.metcon,
          movements: [
            ...prev.metcon.movements,
            {
              name: 'Nuovo esercizio circuito',
              repsOrDist: '15 ripetizioni',
              repsNum: 15,
              semanticSnapshot: buildMetconMovementSemanticSnapshot({
                name: 'Nuovo esercizio circuito',
                variants
              })
            }
          ]
        })
      };
    });
  };

  const handleRemoveMetconMovement = (idx: number) => {
    const currentMetcon = editedRoutine.metcon;
    if (!currentMetcon || currentMetcon.type === 'interval') return;
    if (idx < 0 || idx >= currentMetcon.movements.length) return;
    invalidateMetconDiagnostics();
    setEditedRoutine(prev => {
      if (!prev.metcon || prev.metcon.type === 'interval') return prev;
      return {
        ...prev,
        metcon: syncRoutineEmomTiming({
          ...prev.metcon,
          movements: prev.metcon.movements.filter((_, i) => i !== idx)
        })
      };
    });
  };

  // --- Cardio Editing Helpers ---
  const handleToggleCardio = (enabled: boolean) => {
    if (enabled && !editedRoutine.cardio) {
      setEditedRoutine(prev => ({
        ...prev,
        isRestDay: false,
        cardio: {
          title: 'Vogatore Fondo Z2',
          equipment: 'vogatore',
          durationMin: 20,
          distanceMeters: 4000,
          caloriesKcal: 200,
          description: 'Lavoro aerobico costante in Zona 2.'
        }
      }));
    } else if (!enabled) {
      setEditedRoutine(prev => ({ ...prev, cardio: undefined }));
    }
  };

  return (
    <>
      <ConfirmDialog
        isOpen={isOpen && showDeleteConfirm}
        variant="danger"
        title="Eliminare questa scheda?"
        description={`Confermi di voler eliminare definitivamente "${editedRoutine.title}"?`}
        confirmLabel="Sì, Elimina"
        cancelLabel="Annulla"
        onCancel={() => setShowDeleteConfirm(false)}
        onConfirm={() => {
          setShowDeleteConfirm(false);
          handleDeleteRoutine();
        }}
      />

      <ModalShell
        isOpen={isOpen}
        onClose={onClose}
        role="dialog"
        ariaLabelledBy={titleId}
        size="lg"
        placement="bottom-sm-center"
        panelClassName="bg-zinc-900 border-t sm:border border-zinc-800 rounded-t-3xl sm:rounded-3xl w-full max-h-[93dvh] flex flex-col overflow-hidden shadow-2xl sheet-panel-enter"
      >
        <div
          aria-hidden="true"
          className="sm:hidden w-10 h-1 bg-zinc-700 rounded-full mx-auto mt-2.5 shrink-0"
        />

        {/* Header */}
        <div className="p-4 border-b border-zinc-800 flex items-center justify-between shrink-0">
          <div className="min-w-0 pr-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-400">
              Editor Struttura Completa
            </span>
            <h2 id={titleId} className="text-base font-bold text-white truncate">
              {editedRoutine.dayLabel} • {editedRoutine.title}
            </h2>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {routines.length > 1 && (
              <button
                type="button"
                onClick={() => setShowDeleteConfirm(true)}
                className="min-w-[44px] min-h-[44px] w-11 h-11 rounded-xl bg-zinc-800 hover:bg-red-500/15 text-zinc-400 hover:text-red-400 flex items-center justify-center transition-colors"
                title="Elimina questa scheda"
                aria-label="Elimina scheda"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
            <ModalCloseButton onClick={onClose} ariaLabel="Chiudi editor scheda" />
          </div>
        </div>

        {/* Editor Section Tabs */}
        <div className="px-4 py-2.5 bg-zinc-950/70 border-b border-zinc-800 grid grid-cols-3 gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setEditorTab('structure')}
            className={`min-h-[44px] py-2 px-1.5 rounded-xl text-[11px] font-bold flex items-center justify-center gap-1 min-w-0 transition-all ${
              editorTab === 'structure'
                ? 'bg-emerald-500 text-zinc-950 shadow-sm'
                : 'bg-zinc-900 text-zinc-400 hover:text-white border border-zinc-800'
            }`}
          >
            <Layers className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Struttura</span>
          </button>

          <button
            type="button"
            onClick={() => setEditorTab('metcon')}
            className={`min-h-[44px] py-2 px-1.5 rounded-xl text-[11px] font-bold flex items-center justify-center gap-1 min-w-0 transition-all ${
              editorTab === 'metcon'
                ? 'bg-orange-500 text-zinc-950 shadow-sm'
                : 'bg-zinc-900 text-zinc-400 hover:text-white border border-zinc-800'
            }`}
          >
            <Flame className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Metcon / SEAL</span>
          </button>

          <button
            type="button"
            onClick={() => setEditorTab('cardio')}
            className={`min-h-[44px] py-2 px-1.5 rounded-xl text-[11px] font-bold flex items-center justify-center gap-1 min-w-0 transition-all ${
              editorTab === 'cardio'
                ? 'bg-cyan-500 text-zinc-950 shadow-sm'
                : 'bg-zinc-900 text-zinc-400 hover:text-white border border-zinc-800'
            }`}
          >
            <Activity className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Cardio & Info</span>
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {bannerState && (
            <div
              data-testid="routine-editor-banner"
              data-banner-tone={bannerState.tone}
              role={bannerState.tone === 'error' ? 'alert' : 'status'}
              className={`p-2.5 border rounded-2xl flex items-center gap-2 text-xs font-bold ${
                bannerState.tone === 'success'
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                  : bannerState.tone === 'warning'
                  ? 'bg-amber-500/15 border-amber-500/40 text-amber-200'
                  : 'bg-red-500/15 border-red-500/40 text-red-200'
              }`}
            >
              {bannerState.tone === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              ) : bannerState.tone === 'warning' ? (
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
              )}
              <span>{bannerState.message}</span>
            </div>
          )}

          {/* TAB 1: STRUTTURA COMPLETA */}
          {editorTab === 'structure' && (
            <>
              {/* Metadata & Day */}
              <div className="bg-zinc-950/60 border border-zinc-800 rounded-2xl p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-zinc-300 uppercase tracking-wider">
                    Impostazioni Generali
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowTemplateReplacePicker(v => !v)}
                    className="px-2.5 py-1 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/30 text-cyan-300 text-[10px] font-bold flex items-center gap-1"
                  >
                    <Trophy className="w-3 h-3" />
                    <span>Carica Format Standard</span>
                  </button>
                </div>

                {showTemplateReplacePicker && (
                  <div className="p-2.5 bg-zinc-900 border border-cyan-500/30 rounded-xl space-y-2">
                    <div className="text-[10px] font-bold text-cyan-300">
                      Sostituisci la struttura di questa scheda con un format riconosciuto:
                    </div>
                    <div className="max-h-44 overflow-y-auto space-y-1 pr-1">
                      {STANDARD_PROGRAM_TEMPLATES.map(tpl => (
                        <button
                          key={tpl.id}
                          type="button"
                          onClick={() => handleLoadStandardFormat(tpl.id)}
                          className="w-full text-left p-2 rounded-lg bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-white truncate">{tpl.name}</div>
                            <div className="text-[10px] text-zinc-400 truncate">{tpl.badge} • {tpl.authorOrOrigin}</div>
                          </div>
                          <span className="text-[10px] font-bold text-cyan-400 shrink-0">Applica</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] font-semibold text-zinc-400 mb-0.5">
                      Titolo Seduta
                    </label>
                    <input
                      type="text"
                      value={editedRoutine.title}
                      onFocus={e => e.currentTarget.select()}
                      onChange={e => setEditedRoutine(prev => ({ ...prev, title: e.target.value }))}
                      className="w-full bg-zinc-900 border border-zinc-700 rounded-xl px-2.5 py-1.5 text-xs font-bold text-white focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-zinc-400 mb-0.5">
                      Sottotitolo / Focus
                    </label>
                    <input
                      type="text"
                      value={editedRoutine.subtitle}
                      onFocus={e => e.currentTarget.select()}
                      onChange={e => setEditedRoutine(prev => ({ ...prev, subtitle: e.target.value }))}
                      className="w-full bg-zinc-900 border border-zinc-700 rounded-xl px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] font-semibold text-zinc-400 mb-0.5">
                      Giorno Assegnato
                    </label>
                    <select
                      value={editedRoutine.dayKey}
                      onChange={e => handleDayChange(e.target.value as any)}
                      className="w-full bg-zinc-900 border border-zinc-700 rounded-xl px-2.5 py-1.5 text-xs text-white"
                    >
                      {DAY_OPTIONS.map(d => (
                        <option key={d.key} value={d.key}>
                          {d.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-zinc-400 mb-0.5">
                      Etichetta Schema / Codice
                    </label>
                    <input
                      type="text"
                      value={editedRoutine.orderCode}
                      onFocus={e => e.currentTarget.select()}
                      onChange={e => setEditedRoutine(prev => ({ ...prev, orderCode: e.target.value }))}
                      className="w-full bg-zinc-900 border border-zinc-700 rounded-xl px-2.5 py-1.5 text-xs font-mono text-white focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                </div>

                {/* Rest Day Toggle */}
                <label className="flex items-center justify-between pt-1.5 border-t border-zinc-800/80 cursor-pointer">
                  <span className="text-[11px] font-semibold text-zinc-300 flex items-center gap-1.5">
                    <Coffee className="w-3.5 h-3.5 text-zinc-400" />
                    Imposta come Giorno di Riposo
                  </span>
                  <input
                    type="checkbox"
                    checked={!!editedRoutine.isRestDay}
                    onChange={e => setEditedRoutine(prev => ({ ...prev, isRestDay: e.target.checked }))}
                    className="w-4 h-4 rounded text-emerald-500 bg-zinc-800 border-zinc-700"
                  />
                </label>
              </div>

              {/* SECTION A: BLOCCHI SINGOLI / SERIE CLASSICHE (Forza, PPL, Accessori) */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <Dumbbell className="w-4 h-4 text-violet-400" />
                    <span className="text-xs font-bold text-zinc-200 uppercase tracking-wider">
                      Serie Classiche / Singoli ({standaloneList.length})
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openCreateModal('standalone_block')}
                      className="px-2 py-1 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-300 border border-zinc-700 text-[10px] font-bold flex items-center gap-1"
                    >
                      <Plus className="w-3 h-3" />
                      <span>Crea Nuovo</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleOpenExercisePicker('add_standalone')}
                      className="px-2.5 py-1 rounded-xl bg-violet-500/20 hover:bg-violet-500/30 text-violet-200 border border-violet-500/40 text-[10px] font-black flex items-center gap-1"
                    >
                      <Plus className="w-3 h-3 stroke-[3]" />
                      <span>Scegli Esercizio</span>
                    </button>
                  </div>
                </div>

                {standaloneList.length === 0 ? (
                  <div className="p-3 bg-zinc-950/50 border border-dashed border-zinc-800 rounded-2xl text-center text-[11px] text-zinc-500">
                    Nessun esercizio singolo configurato. Tocca <strong>+ Scegli Esercizio</strong> per aggiungerne dal menu rapido.
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {standaloneList.map((block, bIdx) => (
                      <div
                        key={block.id}
                        className="bg-zinc-800/50 border border-violet-500/25 rounded-2xl p-3 space-y-2"
                      >
                        <div className="flex items-center justify-between">
                          <span className="px-2 py-0.5 rounded-md bg-violet-500/20 text-violet-300 border border-violet-500/30 text-[10px] font-black">
                            Blocco {bIdx + 1}
                          </span>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              disabled={bIdx === 0}
                              onClick={() => moveStandaloneBlock(bIdx, 'up')}
                              className="p-1 text-zinc-400 hover:text-white disabled:opacity-30"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={bIdx === standaloneList.length - 1}
                              onClick={() => moveStandaloneBlock(bIdx, 'down')}
                              className="p-1 text-zinc-400 hover:text-white disabled:opacity-30"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => removeStandaloneBlock(block.id)}
                              className="p-1 text-zinc-500 hover:text-red-400"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        {(() => {
                          const blockVariant = variants.find(v => v.id === block.variantId);
                          const blockArchived = isVariantArchived(blockVariant);
                          return (
                            <div className="space-y-1.5">
                              <button
                                type="button"
                                onClick={() =>
                                  handleOpenExercisePicker('replace_standalone', block.variantId, block.id)
                                }
                                className="w-full bg-zinc-900 hover:bg-zinc-850 border border-zinc-700 hover:border-violet-500/50 rounded-xl px-3 py-2 text-left flex items-center justify-between gap-2 transition-colors"
                              >
                                <span className="text-xs font-bold text-white truncate flex items-center gap-1.5">
                                  <span className="truncate">{block.label}</span>
                                  {blockArchived && (
                                    <span className="px-1.5 py-0.5 rounded-md bg-amber-500/20 border border-amber-500/35 text-amber-300 text-[10px] font-bold shrink-0 inline-flex items-center gap-1">
                                      <Archive className="w-2.5 h-2.5" />
                                      Archiviato
                                    </span>
                                  )}
                                </span>
                                <span className="text-[10px] font-bold text-violet-300 shrink-0">
                                  {blockArchived ? 'Sostituisci' : 'Cambia →'}
                                </span>
                              </button>
                              {blockArchived && blockVariant && (
                                <div className="flex items-center justify-end">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleRestoreArchivedSlotVariant(
                                        blockVariant.id,
                                        blockVariant.name
                                      )
                                    }
                                    className="px-2 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-200 text-[10px] font-bold inline-flex items-center gap-1"
                                  >
                                    <RotateCcw className="w-3 h-3" />
                                    Ripristina
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })()}

                        <div className="grid grid-cols-3 gap-2">
                          <div>
                            <label className="block text-[10px] text-zinc-400 mb-0.5">Serie</label>
                            <EditableNumberInput
                              min={1}
                              max={12}
                              value={block.targetSets}
                              onChange={val =>
                                handleUpdateStandaloneBlock(block.id, b => ({ ...b, targetSets: val }))
                              }
                              className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1 text-xs font-mono font-bold text-white text-center"
                            />
                          </div>

                          <div>
                            <label className="block text-[10px] text-zinc-400 mb-0.5">Ripetizioni</label>
                            <input
                              type="text"
                              value={block.targetReps}
                              onFocus={e => e.currentTarget.select()}
                              onChange={e => {
                                const txt = e.target.value;
                                const parsed = parseInt(txt, 10);
                                handleUpdateStandaloneBlock(block.id, b => ({
                                  ...b,
                                  targetReps: txt,
                                  targetRepsNum: !isNaN(parsed) && parsed > 0 ? parsed : b.targetRepsNum
                                }));
                              }}
                              className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1 text-xs font-mono font-bold text-white text-center"
                            />
                          </div>

                          <div>
                            <label className="block text-[10px] text-zinc-400 mb-0.5">Recupero (s)</label>
                            <EditableNumberInput
                              min={15}
                              max={360}
                              value={block.restBetweenSetsSec}
                              onChange={val =>
                                handleUpdateStandaloneBlock(block.id, b => ({ ...b, restBetweenSetsSec: val }))
                              }
                              className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1 text-xs font-mono font-bold text-white text-center"
                            />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* SECTION B: SUPER SERIE */}
              <div className="space-y-2.5 pt-2 border-t border-zinc-800">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <Layers className="w-4 h-4 text-emerald-400" />
                    <span className="text-xs font-bold text-zinc-200 uppercase tracking-wider">
                      Super Serie ({editedRoutine.superSets.length} coppie)
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => openCreateModal('new_pair')}
                    className="px-2.5 py-1 bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/40 rounded-xl text-[11px] font-bold flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Crea Esercizio</span>
                  </button>
                </div>

                {editedRoutine.superSets.length === 0 ? (
                  <div className="p-3 bg-zinc-950/50 border border-dashed border-zinc-800 rounded-2xl text-center text-[11px] text-zinc-500">
                    Nessuna Super Serie configurata. Puoi lavorare solo a Serie Classiche oppure aggiungere una coppia sotto.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {editedRoutine.superSets.map((pair, idx) => (
                      <div
                        key={pair.id}
                        className="bg-zinc-800/60 border border-zinc-700/60 rounded-2xl p-3 space-y-2.5 shadow-sm"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 flex-1 min-w-0">
                            <input
                              type="text"
                              value={pair.code}
                              onFocus={e => e.currentTarget.select()}
                              onChange={e => handlePairUpdate(pair.id, p => ({ ...p, code: e.target.value }))}
                              className="w-8 h-6 rounded-lg bg-emerald-500/20 text-emerald-400 text-center text-xs font-bold border border-emerald-500/30 shrink-0"
                            />
                            <input
                              type="text"
                              value={pair.title}
                              onFocus={e => e.currentTarget.select()}
                              onChange={e => handlePairUpdate(pair.id, p => ({ ...p, title: e.target.value }))}
                              className="flex-1 min-w-0 bg-zinc-900/70 border border-zinc-700/60 rounded-lg px-2 py-0.5 text-xs font-bold text-white"
                            />
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => duplicatePair(pair)}
                              className="p-1 text-zinc-400 hover:text-emerald-400"
                              title="Duplica coppia"
                            >
                              <Copy className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => movePair(idx, 'up')}
                              className="p-1 text-zinc-400 hover:text-white disabled:opacity-30"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === editedRoutine.superSets.length - 1}
                              onClick={() => movePair(idx, 'down')}
                              className="p-1 text-zinc-400 hover:text-white disabled:opacity-30"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setEditedRoutine(prev => ({
                                  ...prev,
                                  superSets: prev.superSets.filter(p => p.id !== pair.id)
                                }))
                              }
                              className="p-1 text-zinc-500 hover:text-red-400"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        {/* 1° Exercise */}
                        <div className="space-y-1">
                          <div className="flex items-center justify-between">
                            <label className="text-[11px] font-semibold text-emerald-400">
                              1° Esercizio (Fondamentale)
                            </label>
                            <button
                              type="button"
                              onClick={() => openCreateModal('existing_pair_primary', pair.id)}
                              className="text-[10px] text-emerald-400 hover:text-emerald-300 font-bold flex items-center gap-0.5"
                            >
                              <Plus className="w-3 h-3" />
                              <span>Nuovo</span>
                            </button>
                          </div>
                          {(() => {
                            const primaryVariant = variants.find(v => v.id === pair.primary.variantId);
                            const primaryArchived = isVariantArchived(primaryVariant);
                            return (
                              <>
                                <div className="flex gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleOpenExercisePicker('pair_primary', pair.primary.variantId, pair.id)
                                    }
                                    className="flex-1 min-w-0 bg-zinc-900 hover:bg-zinc-850 border border-zinc-700 hover:border-emerald-500/50 rounded-xl px-2.5 py-1.5 text-xs text-white text-left flex items-center justify-between gap-1.5 transition-colors"
                                  >
                                    <span className="font-semibold truncate flex items-center gap-1.5">
                                      <span className="truncate">{pair.primary.label}</span>
                                      {primaryArchived && (
                                        <span className="px-1.5 py-0.5 rounded-md bg-amber-500/20 border border-amber-500/35 text-amber-300 text-[9px] font-bold shrink-0">
                                          Archiviato
                                        </span>
                                      )}
                                    </span>
                                    <span className="text-[10px] text-emerald-400 font-bold shrink-0">
                                      {primaryArchived ? 'Sostituisci' : 'Cambia'}
                                    </span>
                                  </button>
                                  <input
                                    type="text"
                                    value={pair.primary.targetReps}
                                    onFocus={e => e.currentTarget.select()}
                                    onChange={e => {
                                      const txt = e.target.value;
                                      const parsed = parseInt(txt, 10);
                                      handlePairUpdate(pair.id, p => ({
                                        ...p,
                                        primary: {
                                          ...p.primary,
                                          targetReps: txt,
                                          targetRepsNum: !isNaN(parsed) && parsed > 0 ? parsed : p.primary.targetRepsNum
                                        }
                                      }));
                                    }}
                                    title="Ripetizioni target 1° esercizio"
                                    className="w-16 bg-zinc-900 border border-zinc-700 rounded-xl px-2 py-1.5 text-xs font-mono font-bold text-white text-center shrink-0"
                                  />
                                </div>
                                {primaryArchived && primaryVariant && (
                                  <div className="flex items-center justify-end">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleRestoreArchivedSlotVariant(
                                          primaryVariant.id,
                                          primaryVariant.name
                                        )
                                      }
                                      className="px-2 py-0.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-200 text-[10px] font-bold inline-flex items-center gap-1"
                                    >
                                      <RotateCcw className="w-3 h-3" />
                                      Ripristina
                                    </button>
                                  </div>
                                )}
                              </>
                            );
                          })()}
                        </div>

                        {/* 2° Exercise */}
                        <div className="space-y-1">
                          <div className="flex items-center justify-between">
                            <label className="text-[11px] font-semibold text-amber-400">
                              2° Esercizio (Metabolico / Braccia)
                            </label>
                            <button
                              type="button"
                              onClick={() => openCreateModal('existing_pair_secondary', pair.id)}
                              className="text-[10px] text-amber-400 hover:text-amber-300 font-bold flex items-center gap-0.5"
                            >
                              <Plus className="w-3 h-3" />
                              <span>Nuovo</span>
                            </button>
                          </div>
                          {(() => {
                            const secondaryVariant = variants.find(v => v.id === pair.secondary.variantId);
                            const secondaryArchived = isVariantArchived(secondaryVariant);
                            return (
                              <>
                                <div className="flex gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleOpenExercisePicker('pair_secondary', pair.secondary.variantId, pair.id)
                                    }
                                    className="flex-1 min-w-0 bg-zinc-900 hover:bg-zinc-850 border border-zinc-700 hover:border-amber-500/50 rounded-xl px-2.5 py-1.5 text-xs text-white text-left flex items-center justify-between gap-1.5 transition-colors"
                                  >
                                    <span className="font-semibold truncate flex items-center gap-1.5">
                                      <span className="truncate">{pair.secondary.label}</span>
                                      {secondaryArchived && (
                                        <span className="px-1.5 py-0.5 rounded-md bg-amber-500/20 border border-amber-500/35 text-amber-300 text-[9px] font-bold shrink-0">
                                          Archiviato
                                        </span>
                                      )}
                                    </span>
                                    <span className="text-[10px] text-amber-400 font-bold shrink-0">
                                      {secondaryArchived ? 'Sostituisci' : 'Cambia'}
                                    </span>
                                  </button>
                                  <input
                                    type="text"
                                    value={pair.secondary.targetReps}
                                    onFocus={e => e.currentTarget.select()}
                                    onChange={e => {
                                      const txt = e.target.value;
                                      const parsed = parseInt(txt, 10);
                                      handlePairUpdate(pair.id, p => ({
                                        ...p,
                                        secondary: {
                                          ...p.secondary,
                                          targetReps: txt,
                                          targetRepsNum: !isNaN(parsed) && parsed > 0 ? parsed : p.secondary.targetRepsNum
                                        }
                                      }));
                                    }}
                                    title="Ripetizioni target 2° esercizio"
                                    className="w-16 bg-zinc-900 border border-zinc-700 rounded-xl px-2 py-1.5 text-xs font-mono font-bold text-white text-center shrink-0"
                                  />
                                </div>
                                {secondaryArchived && secondaryVariant && (
                                  <div className="flex items-center justify-end">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleRestoreArchivedSlotVariant(
                                          secondaryVariant.id,
                                          secondaryVariant.name
                                        )
                                      }
                                      className="px-2 py-0.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-200 text-[10px] font-bold inline-flex items-center gap-1"
                                    >
                                      <RotateCcw className="w-3 h-3" />
                                      Ripristina
                                    </button>
                                  </div>
                                )}
                              </>
                            );
                          })()}
                        </div>

                        {/* Rounds & Rest */}
                        <div className="grid grid-cols-2 gap-2 pt-1 border-t border-zinc-700/50">
                          <div>
                            <label className="block text-[10px] text-zinc-400 mb-0.5">
                              Giri (Serie)
                            </label>
                            <EditableNumberInput
                              min={1}
                              max={12}
                              value={pair.targetRounds}
                              onChange={val => handlePairUpdate(pair.id, p => ({ ...p, targetRounds: val }))}
                              className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1 text-xs font-mono font-bold text-white text-center"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-zinc-400 mb-0.5">
                              Recupero (secondi)
                            </label>
                            <EditableNumberInput
                              min={15}
                              max={360}
                              value={pair.restBetweenRoundsSec}
                              onChange={val => handlePairUpdate(pair.id, p => ({ ...p, restBetweenRoundsSec: val }))}
                              className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1 text-xs font-mono font-bold text-white text-center"
                            />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <button
                  type="button"
                  onClick={handleAddNewPair}
                  className="w-full py-2.5 px-3 bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-700/80 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Aggiungi Coppia Super Serie</span>
                </button>
              </div>
            </>
          )}

          {/* TAB 2: METCON / NAVY SEAL */}
          {editorTab === 'metcon' && (
            <div className="space-y-3">
              {/* Enable/Disable Metcon + Quick Generators */}
              <div className="bg-zinc-950/70 border border-zinc-800 rounded-2xl p-3 space-y-2.5">
                <label className="min-h-[44px] flex items-center justify-between gap-2 cursor-pointer">
                  <span className="text-xs font-bold text-orange-400 uppercase tracking-wider flex items-center gap-1.5 min-w-0">
                    <Flame className="w-4 h-4 fill-current shrink-0" />
                    <span className="truncate">Circuito Metcon / Conditioning</span>
                  </span>
                  <input
                    type="checkbox"
                    checked={!!editedRoutine.metcon}
                    onChange={e => handleToggleMetcon(e.target.checked)}
                    className="w-5 h-5 rounded text-orange-500 bg-zinc-800 border-zinc-700 shrink-0"
                  />
                </label>

                <MetconGenerationOptionsPanel
                  value={metconGenOptions}
                  onChange={setMetconGenOptions}
                  modeContext="planned"
                  compact
                />

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const { result, snapshot } = generateRoutineMetcon();
                      commitGeneratedMetcon(result, snapshot, {
                        successMessage:
                          result.status === 'complete'
                            ? `Nuovo Metcon casuale: ${result.title}!`
                            : undefined
                      });
                    }}
                    className="flex-1 min-h-[44px] py-2.5 px-3 bg-orange-500/20 hover:bg-orange-500/30 text-orange-300 border border-orange-500/40 rounded-xl text-[11px] font-bold flex items-center justify-center gap-1.5"
                  >
                    <Dices className="w-3.5 h-3.5 shrink-0" />
                    <span>Genera Metcon (9-15')</span>
                  </button>
                </div>

                {(() => {
                  const metconFeedback = metconFeedbackStatus
                    ? formatMetconGenerationFeedback(metconFeedbackStatus)
                    : null;
                  if (!metconFeedback || !metconFeedback.isError) return null;
                  const isErrorTone = metconFeedback.tone === 'error';
                  return (
                    <div
                      data-testid="routine-metcon-feedback"
                      data-feedback-tone={metconFeedback.tone}
                      className={`p-2.5 border rounded-xl space-y-2 ${
                        isErrorTone
                          ? 'bg-red-500/10 border-red-500/35'
                          : 'bg-amber-500/10 border-amber-500/35'
                      }`}
                    >
                      <div
                        className={`flex items-start gap-2 text-xs ${
                          isErrorTone ? 'text-red-200' : 'text-amber-200'
                        }`}
                      >
                        {isErrorTone ? (
                          <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                        ) : (
                          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                        )}
                        <div className="space-y-0.5 min-w-0">
                          <div
                            className={`font-bold uppercase tracking-wider text-[11px] ${
                              isErrorTone ? 'text-red-300' : 'text-amber-300'
                            }`}
                          >
                            {metconFeedback.title}
                          </div>
                          <p role={isErrorTone ? 'alert' : 'status'}>
                            {metconFeedback.message}
                          </p>
                        </div>
                      </div>
                      {metconFeedback.requiresInventoryConfiguration && (
                        <button
                          type="button"
                          onClick={() => setShowInventoryModal(true)}
                          className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-orange-500 hover:bg-orange-400 text-zinc-950 font-bold text-xs uppercase tracking-wider flex items-center justify-center transition-colors"
                        >
                          Configura inventario
                        </button>
                      )}
                    </div>
                  );
                })()}

                {/* CrossFit & Navy SEAL quick loader */}
                <div className="pt-2 border-t border-zinc-800 space-y-2">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <label className="text-[10px] font-bold text-amber-400 uppercase flex items-center gap-1">
                      <Shield className="w-3.5 h-3.5 shrink-0" />
                      <span>WOD CrossFit / SEAL ({filteredEditorWods.length})</span>
                    </label>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setWodFilter('all')}
                        className={`min-h-[36px] px-2.5 py-1 rounded-md text-[10px] font-bold border transition-colors ${
                          wodFilter === 'all'
                            ? 'bg-amber-500 text-zinc-950 border-amber-400'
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
                  <div className="flex gap-2">
                    <select
                      value={activeEditorWodId}
                      onChange={e => setSelectedSealWodId(e.target.value)}
                      aria-label="Seleziona WOD CrossFit o Navy SEAL"
                      className="flex-1 min-w-0 min-h-[44px] bg-zinc-900 border border-zinc-700 rounded-xl px-2.5 py-1.5 text-xs text-white truncate"
                    >
                      <optgroup label="The Girls (CrossFit Benchmark)">
                        {filteredEditorWods.filter(w => w.category === 'the_girls').map(w => (
                          <option key={w.id} value={w.id}>{w.name} ({w.durationMin}')</option>
                        ))}
                      </optgroup>
                      <optgroup label="Navy SEAL & Special Ops">
                        {NAVY_SEAL_WORKOUTS.filter(w => filteredEditorWods.some(fw => fw.id === w.id)).map(w => (
                          <option key={w.id} value={w.id}>{w.name} ({w.durationMin}')</option>
                        ))}
                      </optgroup>
                      <optgroup label="Hero WOD CrossFit">
                        {filteredEditorWods.filter(w => w.category === 'cf_hero').map(w => (
                          <option key={w.id} value={w.id}>{w.name} ({w.durationMin}')</option>
                        ))}
                      </optgroup>
                      <optgroup label="Benchmark & Chipper">
                        {filteredEditorWods.filter(w => w.category === 'benchmark_chipper').map(w => (
                          <option key={w.id} value={w.id}>{w.name} ({w.durationMin}')</option>
                        ))}
                      </optgroup>
                    </select>
                    <button
                      type="button"
                      onClick={handleLoadNavySealPreset}
                      className="min-h-[44px] px-3 py-1.5 bg-amber-500 hover:bg-amber-400 text-zinc-950 font-black text-xs rounded-xl shrink-0"
                    >
                      Carica
                    </button>
                  </div>
                </div>
              </div>

              {editedRoutine.metcon ? (
                <div className="bg-zinc-800/50 border border-zinc-700/60 rounded-2xl p-3 space-y-3">
                  <MetconGenerationDiagnosticsBanner
                    diagnostics={metconUiDiagnostics}
                    hasStaleGenerationOptions={hasStaleGenerationOptions}
                    proposalRevision={metconProposalRevision}
                    testIdPrefix="routine-metcon"
                  />
                  <div>
                    <label className="block text-[10px] text-zinc-400 mb-0.5">Titolo Metcon</label>
                    <input
                      type="text"
                      value={editedRoutine.metcon.title}
                      onFocus={e => e.currentTarget.select()}
                      onChange={e =>
                        setEditedRoutine(prev => ({
                          ...prev,
                          metcon: prev.metcon ? { ...prev.metcon, title: e.target.value } : undefined
                        }))
                      }
                      className="w-full bg-zinc-900 border border-zinc-700 rounded-xl px-2.5 py-1.5 text-xs font-bold text-white"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <div>
                      <label className="block text-[10px] text-zinc-400 mb-0.5">Tipo</label>
                      <select
                        value={editedRoutine.metcon.type}
                        aria-label="Tipo Metcon scheda"
                        onChange={e => {
                          const nextType = e.target.value as NonNullable<
                            WorkoutRoutine['metcon']
                          >['type'];
                          updateMetconStructurally(prevMc =>
                            computeNextRoutineMetconForTypeChange(prevMc, nextType)
                          );
                        }}
                        className="w-full bg-zinc-900 border border-zinc-700 rounded-xl px-2 py-1.5 text-xs text-white"
                      >
                        {editedRoutine.metcon.type === 'interval' && (
                          <option value="interval">Interval (Sequenza strutturata)</option>
                        )}
                        <option value="amrap">AMRAP</option>
                        <option value="for_time">For Time</option>
                        <option value="rounds_cap">Giri Cap</option>
                        <option value="emom">EMOM</option>
                        <option value="tabata">Tabata</option>
                        <option value="free">Libero</option>
                      </select>
                    </div>

                    {editedRoutine.metcon.type === 'emom' ? (
                      <>
                        <div>
                          <label className="block text-[10px] text-zinc-400 mb-0.5">Intervallo EMOM</label>
                          <select
                            value={editedRoutine.metcon.emomIntervalSec ?? ''}
                            onChange={e => {
                              const nextInterval = e.target.value
                                ? Number(e.target.value)
                                : undefined;
                              updateMetconStructurally(mc =>
                                syncRoutineEmomTiming({
                                  ...mc,
                                  emomIntervalSec: nextInterval
                                })
                              );
                            }}
                            aria-label="Intervallo EMOM scheda"
                            className="w-full bg-zinc-900 border border-zinc-700 rounded-xl px-2 py-1.5 text-xs font-mono text-white"
                          >
                            <option value="">Predefinito (60s)</option>
                            <option value={30}>30s</option>
                            <option value={45}>45s</option>
                            <option value={60}>60s</option>
                            <option value={90}>90s</option>
                            <option value={120}>120s</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-[10px] text-zinc-400 mb-0.5">
                            {resolveEffectiveEmomMode(editedRoutine.metcon.emomMode) ===
                            'alternating_station'
                              ? 'Rotazioni Target'
                              : 'Intervalli Target'}
                          </label>
                          <EditableNumberInput
                            min={1}
                            max={METRIC_LIMITS.METCON_ROUNDS_MAX}
                            value={editedRoutine.metcon.targetRounds || 3}
                            onChange={rounds => {
                              const displayedRounds = editedRoutine.metcon?.targetRounds || 3;
                              if (Object.is(rounds, displayedRounds)) return;
                              updateMetconStructurally(mc =>
                                syncRoutineEmomTiming({
                                  ...mc,
                                  targetRounds: rounds
                                })
                              );
                            }}
                            ariaLabel="Giri Target EMOM scheda"
                            className="w-full bg-zinc-900 border border-zinc-700 rounded-xl px-2 py-1.5 text-xs font-mono font-bold text-white text-center"
                          />
                        </div>
                        <div className="sm:col-span-3 bg-zinc-950/70 border border-zinc-800 rounded-xl p-2 space-y-1.5">
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <span className="text-[10px] font-bold text-zinc-300 uppercase tracking-wider">
                              Modalità EMOM
                            </span>
                            {editedRoutine.metcon.emomMode === undefined && (
                              <span className="text-[10px] font-semibold text-amber-300 bg-amber-500/15 border border-amber-500/30 px-1.5 py-0.5 rounded-md">
                                Fallback legacy: Alternating Station
                              </span>
                            )}
                          </div>
                          <div className="grid grid-cols-2 gap-1.5">
                            <button
                              type="button"
                              aria-pressed={
                                resolveEffectiveEmomMode(editedRoutine.metcon.emomMode) ===
                                'alternating_station'
                              }
                              onClick={() => {
                                const currentMode = resolveEffectiveEmomMode(
                                  editedRoutine.metcon?.emomMode
                                );
                                if (currentMode === 'alternating_station') return;
                                updateMetconStructurally(mc =>
                                  syncRoutineEmomTiming({
                                    ...mc,
                                    emomMode: 'alternating_station'
                                  })
                                );
                              }}
                              className={`min-h-[44px] px-2.5 py-1.5 rounded-xl border text-left transition-all ${
                                resolveEffectiveEmomMode(editedRoutine.metcon.emomMode) ===
                                'alternating_station'
                                  ? 'bg-orange-500/20 border-orange-500/50 text-orange-200'
                                  : 'bg-zinc-900 border-zinc-700/70 text-zinc-400 hover:text-white'
                              }`}
                            >
                              <div className="text-[11px] font-bold">Alternating Station</div>
                              <div className="text-[10px] opacity-80 leading-tight">
                                1 movimento per intervallo
                              </div>
                            </button>
                            <button
                              type="button"
                              aria-pressed={
                                resolveEffectiveEmomMode(editedRoutine.metcon.emomMode) ===
                                'all_movements'
                              }
                              onClick={() => {
                                const currentMode = resolveEffectiveEmomMode(
                                  editedRoutine.metcon?.emomMode
                                );
                                if (currentMode === 'all_movements') return;
                                updateMetconStructurally(mc =>
                                  syncRoutineEmomTiming({
                                    ...mc,
                                    emomMode: 'all_movements'
                                  })
                                );
                              }}
                              className={`min-h-[44px] px-2.5 py-1.5 rounded-xl border text-left transition-all ${
                                resolveEffectiveEmomMode(editedRoutine.metcon.emomMode) ===
                                'all_movements'
                                  ? 'bg-orange-500/20 border-orange-500/50 text-orange-200'
                                  : 'bg-zinc-900 border-zinc-700/70 text-zinc-400 hover:text-white'
                              }`}
                            >
                              <div className="text-[11px] font-bold">All Movements</div>
                              <div className="text-[10px] opacity-80 leading-tight">
                                Tutti i movimenti in ogni intervallo
                              </div>
                            </button>
                          </div>
                          {(() => {
                            const timing = tryComputeEmomTiming({
                              movementsCount: editedRoutine.metcon.movements.length,
                              targetRounds: editedRoutine.metcon.targetRounds || 3,
                              emomIntervalSec: editedRoutine.metcon.emomIntervalSec,
                              emomMode: editedRoutine.metcon.emomMode
                            });
                            if (!timing.ok) {
                              return (
                                <p className="text-[10px] font-semibold text-amber-300">
                                  {timing.error}
                                </p>
                              );
                            }
                            return (
                              <p
                                data-testid="emom-routine-summary"
                                className="text-[10px] font-mono text-orange-300"
                              >
                                {timing.value.effectiveMode === 'alternating_station'
                                  ? `${editedRoutine.metcon.movements.length} mov. × ${timing.value.targetRounds} rotazioni = ${timing.value.totalIntervals} intervalli · ${formatEmomDurationLabel(timing.value.totalDurationSec)} (${timing.value.totalDurationSec}s)`
                                  : `${timing.value.totalIntervals} intervalli (tutti i ${editedRoutine.metcon.movements.length} mov.) · ${formatEmomDurationLabel(timing.value.totalDurationSec)} (${timing.value.totalDurationSec}s)`}
                              </p>
                            );
                          })()}
                        </div>
                      </>
                    ) : editedRoutine.metcon.type === 'tabata' ? (
                      <>
                        <div>
                          <label className="block text-[10px] text-zinc-400 mb-0.5">Round (20s/10s)</label>
                          <EditableNumberInput
                            min={1}
                            max={METRIC_LIMITS.METCON_ROUNDS_MAX}
                            fallbackValue={TABATA_DEFAULT_ROUNDS}
                            value={
                              editedRoutine.metcon.targetRounds ??
                              (editedRoutine.metcon.timeCapSec && editedRoutine.metcon.timeCapSec > 0
                                ? Math.max(
                                    1,
                                    Math.ceil(editedRoutine.metcon.timeCapSec / TABATA_CYCLE_SEC)
                                  )
                                : TABATA_DEFAULT_ROUNDS)
                            }
                            onChange={rounds => {
                              const mcCurrent = editedRoutine.metcon;
                              if (!mcCurrent) return;
                              const displayedTabataRounds =
                                mcCurrent.targetRounds ??
                                (mcCurrent.timeCapSec && mcCurrent.timeCapSec > 0
                                  ? Math.max(
                                      1,
                                      Math.ceil(mcCurrent.timeCapSec / TABATA_CYCLE_SEC)
                                    )
                                  : TABATA_DEFAULT_ROUNDS);
                              if (Object.is(rounds, displayedTabataRounds)) return;
                              updateMetconStructurally(mc => ({
                                ...mc,
                                targetRounds: rounds,
                                durationSec: rounds * TABATA_CYCLE_SEC,
                                timeCapSec: rounds * TABATA_CYCLE_SEC
                              }));
                            }}
                            ariaLabel="Round Tabata scheda"
                            className="w-full bg-zinc-900 border border-zinc-700 rounded-xl px-2 py-1.5 text-xs font-mono font-bold text-white text-center"
                          />
                        </div>
                        <div className="flex flex-col justify-end pb-1">
                          <span className="text-[10px] text-zinc-400">Durata totale</span>
                          <span className="text-xs font-mono font-bold text-orange-300">
                            {formatEmomDurationLabel(
                              (editedRoutine.metcon.targetRounds ?? TABATA_DEFAULT_ROUNDS) *
                                TABATA_CYCLE_SEC
                            )}
                          </span>
                        </div>
                      </>
                    ) : editedRoutine.metcon.type === 'for_time' ? (
                      <>
                        <div>
                          <div className="flex items-center justify-between mb-0.5">
                            <label className="text-[10px] text-zinc-400">Cap (opz.)</label>
                            <input
                              type="checkbox"
                              checked={Boolean(
                                editedRoutine.metcon.timeCapSec &&
                                  editedRoutine.metcon.timeCapSec > 0
                              )}
                              onChange={e => {
                                const enabled = e.target.checked;
                                updateMetconStructurally(mc => ({
                                  ...mc,
                                  timeCapSec: enabled ? 600 : undefined,
                                  durationSec: enabled ? 600 : 0
                                }));
                              }}
                              aria-label="Attiva Cap For Time scheda"
                              className="rounded text-orange-500 bg-zinc-800 border-zinc-700"
                            />
                          </div>
                          {editedRoutine.metcon.timeCapSec && editedRoutine.metcon.timeCapSec > 0 ? (
                            <EditableNumberInput
                              min={1}
                              max={METRIC_LIMITS.METCON_TIME_CAP_MIN_MAX}
                              value={Math.max(1, Math.round(editedRoutine.metcon.timeCapSec / 60))}
                              onChange={mins => {
                                const capSec = editedRoutine.metcon?.timeCapSec;
                                if (!capSec || capSec <= 0) return;
                                const displayedCapMin = Math.max(1, Math.round(capSec / 60));
                                if (Object.is(mins, displayedCapMin)) return;
                                updateMetconStructurally(mc => ({
                                  ...mc,
                                  durationSec: mins * 60,
                                  timeCapSec: mins * 60
                                }));
                              }}
                              ariaLabel="Cap For Time minuti scheda"
                              className="w-full bg-zinc-900 border border-zinc-700 rounded-xl px-2 py-1.5 text-xs font-mono font-bold text-white text-center"
                            />
                          ) : (
                            <div className="w-full bg-zinc-950/70 border border-zinc-800 rounded-xl px-2 py-1.5 text-[10px] text-zinc-500 text-center">
                              Senza Cap
                            </div>
                          )}
                        </div>
                        <div>
                          <label className="block text-[10px] text-zinc-400 mb-0.5">Giri Target</label>
                          <EditableNumberInput
                            min={1}
                            max={METRIC_LIMITS.METCON_ROUNDS_MAX}
                            value={editedRoutine.metcon.targetRounds || 3}
                            onChange={rounds => {
                              const displayedRounds = editedRoutine.metcon?.targetRounds || 3;
                              if (Object.is(rounds, displayedRounds)) return;
                              updateMetconStructurally(mc => ({
                                ...mc,
                                targetRounds: rounds
                              }));
                            }}
                            ariaLabel="Giri Target For Time scheda"
                            className="w-full bg-zinc-900 border border-zinc-700 rounded-xl px-2 py-1.5 text-xs font-mono font-bold text-white text-center"
                          />
                        </div>
                      </>
                    ) : editedRoutine.metcon.type === 'amrap' ? (
                      <div className="sm:col-span-2">
                        <label className="block text-[10px] text-zinc-400 mb-0.5">Durata AMRAP (min)</label>
                        <EditableNumberInput
                          min={1}
                          max={METRIC_LIMITS.METCON_TIME_CAP_MIN_MAX}
                          value={Math.max(
                            1,
                            Math.round(
                              (editedRoutine.metcon.timeCapSec ||
                                editedRoutine.metcon.durationSec ||
                                480) / 60
                            )
                          )}
                          onChange={mins => {
                            const mcCurrent = editedRoutine.metcon;
                            if (!mcCurrent) return;
                            const displayedMins = Math.max(
                              1,
                              Math.round((mcCurrent.timeCapSec || mcCurrent.durationSec || 480) / 60)
                            );
                            if (Object.is(mins, displayedMins)) return;
                            updateMetconStructurally(mc => ({
                              ...mc,
                              durationSec: mins * 60,
                              timeCapSec: mins * 60
                            }));
                          }}
                          ariaLabel="Durata AMRAP minuti scheda"
                          className="w-full bg-zinc-900 border border-zinc-700 rounded-xl px-2 py-1.5 text-xs font-mono font-bold text-white text-center"
                        />
                      </div>
                    ) : editedRoutine.metcon.type === 'rounds_cap' ? (
                      <>
                        <div>
                          <label className="block text-[10px] text-zinc-400 mb-0.5">Finestra (min)</label>
                          <EditableNumberInput
                            min={1}
                            max={METRIC_LIMITS.METCON_TIME_CAP_MIN_MAX}
                            value={Math.max(
                              1,
                              Math.round(
                                (editedRoutine.metcon.timeCapSec ||
                                  editedRoutine.metcon.durationSec ||
                                  600) / 60
                              )
                            )}
                            onChange={mins => {
                              const mcCurrent = editedRoutine.metcon;
                              if (!mcCurrent) return;
                              const displayedMins = Math.max(
                                1,
                                Math.round(
                                  (mcCurrent.timeCapSec || mcCurrent.durationSec || 600) / 60
                                )
                              );
                              if (Object.is(mins, displayedMins)) return;
                              updateMetconStructurally(mc => ({
                                ...mc,
                                durationSec: mins * 60,
                                timeCapSec: mins * 60
                              }));
                            }}
                            ariaLabel="Finestra Rounds Cap minuti scheda"
                            className="w-full bg-zinc-900 border border-zinc-700 rounded-xl px-2 py-1.5 text-xs font-mono font-bold text-white text-center"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] text-zinc-400 mb-0.5">Giri rif. (opz.)</label>
                          <EditableNumberInput
                            min={0}
                            max={METRIC_LIMITS.METCON_ROUNDS_MAX}
                            allowEmptyZero
                            value={editedRoutine.metcon.targetRounds || 0}
                            onChange={rounds => {
                              const displayedRefRounds = editedRoutine.metcon?.targetRounds || 0;
                              if (Object.is(rounds, displayedRefRounds)) return;
                              updateMetconStructurally(mc => ({
                                ...mc,
                                targetRounds: rounds > 0 ? rounds : undefined
                              }));
                            }}
                            placeholder="-"
                            ariaLabel="Giri riferimento Rounds Cap scheda"
                            className="w-full bg-zinc-900 border border-zinc-700 rounded-xl px-2 py-1.5 text-xs font-mono font-bold text-white text-center"
                          />
                        </div>
                      </>
                    ) : editedRoutine.metcon.type === 'interval' ? (
                      <div className="sm:col-span-2 flex flex-col justify-end gap-1 pb-1">
                        {routineIntervalPlanState?.ok ? (
                          <span
                            data-testid="routine-interval-summary"
                            className="text-[11px] font-mono text-orange-300"
                          >
                            {editedRoutine.metcon.intervalSequence?.stations.length ?? 0} stazioni ·{' '}
                            {routineIntervalPlanState.value.stationSlots.length} slot (
                            {editedRoutine.metcon.intervalSequence?.rounds ?? 1} giri) ·{' '}
                            {routineIntervalPlanState.value.durationSummary.prescribedDurationSec !== null
                              ? formatEmomDurationLabel(
                                  routineIntervalPlanState.value.durationSummary.prescribedDurationSec
                                )
                              : 'misto/prescrizione'}
                          </span>
                        ) : (
                          <div
                            data-testid="routine-interval-invalid-alert"
                            role="alert"
                            className="p-2 rounded-lg bg-red-500/15 border border-red-500/40 text-[11px] text-red-200 font-semibold"
                          >
                            Sequenza INTERVAL non valida: {routineIntervalPlanState?.errors[0] || 'configurazione incompleta'}.
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="sm:col-span-2 flex items-end pb-1">
                        <span className="text-[11px] text-zinc-400 italic">
                          Timer libero ascendente · Nessun Cap o target
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Editable Movements */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-bold text-zinc-300 uppercase">
                        Movimenti ({editedRoutine.metcon.movements.length})
                      </span>
                      <button
                        type="button"
                        onClick={handleAddMetconMovement}
                        disabled={editedRoutine.metcon.type === 'interval'}
                        className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-orange-500/20 text-orange-300 text-[10px] font-bold flex items-center gap-1 disabled:opacity-40 disabled:cursor-not-allowed"
                      >
                        <Plus className="w-3 h-3" />
                        <span>Aggiungi</span>
                      </button>
                    </div>

                    {editedRoutine.metcon.type === 'interval' && (
                      <p
                        data-testid="routine-interval-locked-notice"
                        className="text-[11px] text-zinc-400 italic bg-zinc-950/60 border border-zinc-800 rounded-xl px-2.5 py-2"
                      >
                        La struttura delle stazioni INTERVAL in scheda è bloccata per preservare sequenza, tempi e recuperi (puoi comunque modificare titolo, note o cambiare formato).
                      </p>
                    )}

                    {editedRoutine.metcon.movements.map((mov, mIdx) => {
                      const isIntervalLocked = editedRoutine.metcon?.type === 'interval';
                      return (
                      <div key={mIdx} className="bg-zinc-950/70 border border-zinc-800 rounded-xl p-2 space-y-1.5">
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={mov.name}
                            disabled={isIntervalLocked}
                            onFocus={e => e.currentTarget.select()}
                            onChange={e => handleUpdateMetconMovement(mIdx, { name: e.target.value })}
                            placeholder="Nome esercizio"
                            className="flex-1 min-w-0 bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1 text-xs font-bold text-white disabled:opacity-60 disabled:cursor-not-allowed"
                          />
                          <button
                            type="button"
                            disabled={isIntervalLocked}
                            onClick={() => handleRemoveMetconMovement(mIdx)}
                            aria-label={`Rimuovi movimento ${mIdx + 1}`}
                            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg text-zinc-500 hover:text-red-400 hover:bg-zinc-800 shrink-0 disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>

                        <div className="grid grid-cols-3 gap-1.5">
                          <div>
                            <label className="block text-[9px] text-zinc-500">Target</label>
                            <input
                              type="text"
                              value={mov.repsOrDist}
                              disabled={isIntervalLocked}
                              onFocus={e => e.currentTarget.select()}
                              onChange={e => handleUpdateMetconMovement(mIdx, { repsOrDist: e.target.value })}
                              placeholder="15 reps"
                              className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1 text-[11px] text-orange-300 font-mono disabled:opacity-60 disabled:cursor-not-allowed"
                            />
                          </div>
                          <div>
                            <label className="block text-[9px] text-zinc-500">Kg (opz.)</label>
                            <EditableNumberInput
                              allowDecimal
                              allowEmptyZero
                              disabled={isIntervalLocked}
                              min={0}
                              max={METRIC_LIMITS.METCON_WEIGHT_KG_MAX}
                              value={mov.weightKg || 0}
                              onChange={val =>
                                handleUpdateMetconMovement(mIdx, { weightKg: val > 0 ? val : undefined })
                              }
                              placeholder="0"
                              className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1 text-[11px] text-white font-mono text-center disabled:opacity-60 disabled:cursor-not-allowed"
                            />
                          </div>
                          <div>
                            <label className="block text-[9px] text-zinc-500">Cal (opz.)</label>
                            <EditableNumberInput
                              allowEmptyZero
                              disabled={isIntervalLocked}
                              min={0}
                              max={METRIC_LIMITS.CALORIES_MAX}
                              value={mov.caloriesKcal || 0}
                              onChange={val =>
                                handleUpdateMetconMovement(mIdx, { caloriesKcal: val > 0 ? val : undefined })
                              }
                              placeholder="0"
                              className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1 text-[11px] text-white font-mono text-center disabled:opacity-60 disabled:cursor-not-allowed"
                            />
                          </div>
                        </div>
                      </div>
                      );
                    })}
                  </div>

                  <div>
                    <label className="block text-[10px] text-zinc-400 mb-0.5">Istruzioni & Note</label>
                    <textarea
                      rows={2}
                      value={editedRoutine.metcon.instructions}
                      onChange={e =>
                        setEditedRoutine(prev => ({
                          ...prev,
                          metcon: prev.metcon ? { ...prev.metcon, instructions: e.target.value } : undefined
                        }))
                      }
                      className="w-full bg-zinc-900 border border-zinc-700 rounded-xl px-2.5 py-1.5 text-xs text-white resize-none"
                    />
                  </div>
                </div>
              ) : (
                <div className="p-5 bg-zinc-950/60 border border-zinc-800 rounded-2xl text-center text-xs text-zinc-400">
                  Attiva l'interruttore sopra oppure carica un circuito casuale o un Hero WOD Navy SEAL.
                </div>
              )}
            </div>
          )}

          {/* TAB 3: CARDIO & INFO & ELIMINA */}
          {editorTab === 'cardio' && (
            <div className="space-y-3">
              {/* Cardio Finisher Config */}
              <div className="bg-zinc-950/70 border border-zinc-800 rounded-2xl p-3 space-y-2.5">
                <label className="min-h-[44px] flex items-center justify-between gap-2 cursor-pointer">
                  <span className="text-xs font-bold text-cyan-400 uppercase tracking-wider flex items-center gap-1.5 min-w-0">
                    <Activity className="w-4 h-4 shrink-0" />
                    <span className="truncate">Cardio Finale in Scheda</span>
                  </span>
                  <input
                    type="checkbox"
                    checked={!!editedRoutine.cardio}
                    onChange={e => handleToggleCardio(e.target.checked)}
                    className="w-5 h-5 rounded text-cyan-500 bg-zinc-800 border-zinc-700 shrink-0"
                  />
                </label>

                {editedRoutine.cardio && (
                  <div className="space-y-2.5 pt-2 border-t border-zinc-800">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[10px] text-zinc-400 mb-0.5">Titolo Cardio</label>
                        <input
                          type="text"
                          value={editedRoutine.cardio.title}
                          onFocus={e => e.currentTarget.select()}
                          onChange={e =>
                            setEditedRoutine(prev => ({
                              ...prev,
                              cardio: prev.cardio ? { ...prev.cardio, title: e.target.value } : undefined
                            }))
                          }
                          className="w-full bg-zinc-900 border border-zinc-700 rounded-xl px-2.5 py-1.5 text-xs text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-zinc-400 mb-0.5">Attrezzatura</label>
                        <select
                          value={editedRoutine.cardio.equipment}
                          onChange={e =>
                            setEditedRoutine(prev => ({
                              ...prev,
                              cardio: prev.cardio ? { ...prev.cardio, equipment: e.target.value } : undefined
                            }))
                          }
                          className="w-full bg-zinc-900 border border-zinc-700 rounded-xl px-2.5 py-1.5 text-xs text-white"
                        >
                          <option value="vogatore">Vogatore</option>
                          <option value="air_bike">Air Bike</option>
                          <option value="skierg">SkiErg</option>
                          <option value="tapis_roulant">Tapis Roulant / Corsa</option>
                          <option value="cyclette">Cyclette</option>
                        </select>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <label className="block text-[10px] text-zinc-400 mb-0.5">Minuti</label>
                        <EditableNumberInput
                          min={1}
                          max={180}
                          value={editedRoutine.cardio.durationMin}
                          onChange={val =>
                            setEditedRoutine(prev => ({
                              ...prev,
                              cardio: prev.cardio ? { ...prev.cardio, durationMin: val } : undefined
                            }))
                          }
                          className="w-full bg-zinc-900 border border-zinc-700 rounded-xl px-2 py-1.5 text-xs font-mono font-bold text-white text-center"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-zinc-400 mb-0.5">Metri (opz.)</label>
                        <EditableNumberInput
                          min={0}
                          max={50000}
                          allowEmptyZero
                          value={editedRoutine.cardio.distanceMeters || 0}
                          onChange={val =>
                            setEditedRoutine(prev => ({
                              ...prev,
                              cardio: prev.cardio
                                ? { ...prev.cardio, distanceMeters: val > 0 ? val : undefined }
                                : undefined
                            }))
                          }
                          placeholder="0"
                          className="w-full bg-zinc-900 border border-zinc-700 rounded-xl px-2 py-1.5 text-xs font-mono font-bold text-white text-center"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-zinc-400 mb-0.5">Kcal (opz.)</label>
                        <EditableNumberInput
                          min={0}
                          max={3000}
                          allowEmptyZero
                          value={editedRoutine.cardio.caloriesKcal || 0}
                          onChange={val =>
                            setEditedRoutine(prev => ({
                              ...prev,
                              cardio: prev.cardio
                                ? { ...prev.cardio, caloriesKcal: val > 0 ? val : undefined }
                                : undefined
                            }))
                          }
                          placeholder="0"
                          className="w-full bg-zinc-900 border border-zinc-700 rounded-xl px-2 py-1.5 text-xs font-mono font-bold text-white text-center"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[10px] text-zinc-400 mb-0.5">Descrizione</label>
                      <textarea
                        rows={2}
                        value={editedRoutine.cardio.description}
                        onChange={e =>
                          setEditedRoutine(prev => ({
                            ...prev,
                            cardio: prev.cardio ? { ...prev.cardio, description: e.target.value } : undefined
                          }))
                        }
                        className="w-full bg-zinc-900 border border-zinc-700 rounded-xl px-2.5 py-1.5 text-xs text-white resize-none"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Description */}
              <div className="bg-zinc-950/70 border border-zinc-800 rounded-2xl p-3 space-y-2">
                <label className="block text-xs font-bold text-zinc-300">
                  Descrizione Completa Seduta
                </label>
                <textarea
                  rows={3}
                  value={editedRoutine.description}
                  onChange={e => setEditedRoutine(prev => ({ ...prev, description: e.target.value }))}
                  className="w-full bg-zinc-900 border border-zinc-700 rounded-xl px-2.5 py-2 text-xs text-white resize-none"
                />
              </div>

              {/* Delete Routine Danger Zone */}
              {routines.length > 1 && (
                <div className="bg-red-950/20 border border-red-500/30 rounded-2xl p-3">
                  <button
                    type="button"
                    onClick={() => setShowDeleteConfirm(true)}
                    className="w-full min-h-[44px] py-2.5 px-3 bg-red-500/15 hover:bg-red-500/25 text-red-300 border border-red-500/30 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                    <span>Elimina Questa Scheda</span>
                  </button>
                </div>
              )}
            </div>
          )}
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
            disabled={isRoutineIntervalInvalid}
            onClick={handleSave}
            className="flex-1 min-h-[44px] py-3 bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-black rounded-xl text-xs flex items-center justify-center gap-1.5 shadow-lg shadow-emerald-500/20 transition-all active:scale-98 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <Save className="w-4 h-4" />
            Salva Modifiche
          </button>
        </div>
      </ModalShell>

      {/* Shared Exercise Picker (Pick / Replace / Add Standalone inside Routine) */}
      <ExercisePickerModal
        isOpen={isOpen && exercisePickerTarget.isOpen}
        onClose={() =>
          setExercisePickerTarget({
            isOpen: false,
            targetType: 'add_standalone',
            currentVariantId: ''
          })
        }
        mode={exercisePickerTarget.targetType === 'add_standalone' ? 'add_standalone' : 'pick'}
        variants={variants}
        variantWeights={variantWeights}
        userProfile={userProfile}
        prsResetAt={prsResetAt}
        currentVariantId={exercisePickerTarget.currentVariantId}
        showMasterToggle={false}
        createButtonLabel="Nuovo"
        onRequestCreateCustom={query => {
          const placement: PendingCreateTarget['placement'] =
            exercisePickerTarget.targetType === 'pair_primary'
              ? 'existing_pair_primary'
              : exercisePickerTarget.targetType === 'pair_secondary'
              ? 'existing_pair_secondary'
              : exercisePickerTarget.targetType === 'replace_standalone'
              ? 'replace_standalone'
              : 'standalone_block';
          openCreateModal(placement, exercisePickerTarget.targetId, query);
        }}
        onSelect={(variantId, options) =>
          handlePickedExercise(
            variantId,
            options?.applyToMaster,
            options?.initialSetsPreset
          )
        }
      />

      {/* Shared Custom Exercise Creator */}
      <ExerciseFormModal
        isOpen={isOpen && createFormState.isOpen}
        mode="create"
        prefillName={createFormState.prefillName}
        defaultPattern="custom"
        defaultCategory={
          createFormState.target?.placement === 'existing_pair_secondary'
            ? 'metabolico'
            : 'fondamentale'
        }
        defaultEquipment={
          createFormState.target?.placement === 'existing_pair_secondary'
            ? 'manubri'
            : 'bilanciere'
        }
        existingNames={variants.map(v => v.name)}
        submitLabel="Crea e Inserisci"
        onClose={() =>
          setCreateFormState({ isOpen: false, prefillName: '', target: null })
        }
        onSubmit={handleCreateCustomExerciseSubmit}
      />
      <MetconInventoryModal
        isOpen={isOpen && showInventoryModal}
        onClose={() => setShowInventoryModal(false)}
      />
    </>
  );
};
