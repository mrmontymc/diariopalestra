/**
 * Pure METCON context snapshot, structural change detection, execution evidence,
 * EMOM timing sync, and INTERVAL timeCapSec sanitization helpers.
 *
 * Extracted verbatim in UX-2A from `RoutineEditorModal.tsx` and `MetconCustomizerModal.tsx`.
 * Strictly free of React, DOM, Context, storage, and UI dependencies.
 *
 * Note on intentionally distinct movement comparators:
 * - `hasStructuralMetconMovementChange` (routine / `MetconConfig` context): compares
 *   `variantId`, `name`, `repsOrDist`, `prescriptionUnit`, `repsNum`, `durationSec`,
 *   and finite-positive-normalized `weightKg`, `caloriesKcal`, `distanceMeters`.
 * - `hasStructuralMovementChange` (session customizer / `MetconResultLog` context):
 *   compares `name`, `repsOrDist`, `durationSec`, `weightKg`, `caloriesKcal`, and
 *   positive-normalized `distanceMeters` (without `Number.isFinite` and without
 *   `variantId`/`prescriptionUnit`/`repsNum`).
 * Both semantics are preserved verbatim without merging.
 */

import type {
  ExerciseVariant,
  MetconCatalogAllowedFormat,
  MetconConfig,
  MetconEligibilityRestriction,
  MetconEnvironmentRequirement,
  MetconEquipmentToken,
  MetconExerciseMetadata,
  MetconInventoryAvailabilityState,
  MetconInventoryPresetId,
  MetconMovementItem,
  MetconPrescriptionRange,
  MetconResultLog,
  MovementPattern,
  MuscleGroup,
  RoutineStandaloneBlock,
  SuperSetPair,
  WorkoutRoutine
} from '../types/workout';
import type { MetconIntervalSequenceSpec } from '../types/metconDomain';
import { hasIntervalExecutionProgress } from './intervalEngine';
import { normalizeMetconUserInventory } from './metconInventory';
import {
  TABATA_CYCLE_SEC,
  TABATA_DEFAULT_ROUNDS,
  tryComputeEmomTiming
} from './metconTiming';
import {
  areMetconGenerationOptionsSnapshotsEqual,
  createMetconGenerationOptionsSnapshot,
  type MetconGenerationOptionsSnapshot,
  type MetconGenerationUiOptions
} from './metconUiOptions';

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
  readonly allowedFormats: readonly MetconCatalogAllowedFormat[] | undefined;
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

export function normalizeOptionalPositiveMetric(value: number | undefined): number | undefined {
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

export function syncRoutineEmomTiming(mc: MetconConfig): MetconConfig {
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

export function hasMetconExecutionEvidence(metcon?: MetconResultLog): boolean {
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
  if (
    metcon.completionRecord &&
    metcon.completionRecord.timerOutcome !== 'not_started'
  ) {
    return true;
  }
  if (metcon.intervalState) {
    const intervalState = metcon.intervalState;
    const normalizedStartedAtMs =
      typeof intervalState.phaseStartedAtMs === 'number' &&
      Number.isFinite(intervalState.phaseStartedAtMs) &&
      intervalState.phaseStartedAtMs > 0
        ? intervalState.phaseStartedAtMs
        : undefined;
    const candidateState =
      normalizedStartedAtMs === intervalState.phaseStartedAtMs
        ? intervalState
        : { ...intervalState, phaseStartedAtMs: normalizedStartedAtMs };

    if (hasIntervalExecutionProgress(candidateState)) {
      return true;
    }
    if (
      typeof intervalState.totalRestSecExecuted === 'number' &&
      Number.isFinite(intervalState.totalRestSecExecuted) &&
      intervalState.totalRestSecExecuted > 0
    ) {
      return true;
    }
    if (
      Array.isArray(intervalState.stationResults) &&
      intervalState.stationResults.some(
        sr =>
          (typeof sr.actualWorkSec === 'number' &&
            Number.isFinite(sr.actualWorkSec) &&
            sr.actualWorkSec > 0) ||
          (typeof sr.completedAtMs === 'number' &&
            Number.isFinite(sr.completedAtMs) &&
            sr.completedAtMs > 0)
      )
    ) {
      return true;
    }
  }
  return false;
}

/**
 * MCP-3-F semantic guard: accepts only an explicit, finite, strictly positive `timeCapSec`.
 * Never coerces null, undefined, 0, negative, NaN, or Infinity into a cap value.
 */
export function sanitizeExplicitPositiveTimeCapSec(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? value
    : undefined;
}

/**
 * MCP-3-F semantic guard for editing an INTERVAL `MetconResultLog`:
 * preserves only an explicit finite positive `timeCapSec` coming from an existing
 * `interval` log; never copies `prescribedDurationSec` or `durationSec` into `timeCapSec`.
 */
export function resolveIntervalTimeCapSecForEdit(
  currentMetcon?: Pick<MetconResultLog, 'type' | 'timeCapSec'>
): number | undefined {
  if (currentMetcon?.type !== 'interval') {
    return undefined;
  }
  return sanitizeExplicitPositiveTimeCapSec(currentMetcon.timeCapSec);
}
