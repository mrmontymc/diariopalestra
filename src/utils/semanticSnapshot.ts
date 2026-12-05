import type {
  CardioUserProfile,
  ExerciseLogItem,
  ExerciseSemanticSnapshot,
  ExerciseVariant,
  ResolvedExerciseSemanticSnapshot,
  UnresolvedExerciseSemanticSnapshot
} from '../types/workout';
import { getEffectiveSetVolumeKg } from './bodyweight';
import {
  classifyExerciseSemantics,
  resolveVariantForSemantics
} from './exerciseSemantics';

const DEFAULT_BODYWEIGHT_KG = 75;
const DEFAULT_HEIGHT_CM = 175;

function getEffectiveBiometricsUsed(profile?: CardioUserProfile): {
  bodyweightKgUsed: number;
  heightCmUsed: number;
} {
  const weightKg =
    profile && Number.isFinite(profile.weightKg) && profile.weightKg > 30
      ? profile.weightKg
      : DEFAULT_BODYWEIGHT_KG;
  const heightCm =
    profile && Number.isFinite(profile.heightCm) && profile.heightCm > 100
      ? profile.heightCm
      : DEFAULT_HEIGHT_CM;
  return {
    bodyweightKgUsed: weightKg,
    heightCmUsed: heightCm
  };
}

function buildUnresolvedSemanticSnapshot(): UnresolvedExerciseSemanticSnapshot {
  return {
    formulaVersion: 1,
    variantResolved: false,
    volumeSemantics: 'unresolved',
    is1RmEligible: false,
    isProgressionEligible: false,
    isWeightedVolumeEligible: false,
    isDynamicBodyweightStrength: false,
    recordedVolumeKg: 0
  };
}

function buildResolvedSemanticSnapshot(params: {
  logTarget: Pick<ExerciseLogItem, 'variantId' | 'variantName'>;
  resolvedVariant: Partial<ExerciseVariant>;
  completedSets: Array<{ weight: number; reps: number }>;
  userProfile: CardioUserProfile;
}): ResolvedExerciseSemanticSnapshot {
  const { logTarget, resolvedVariant, completedSets, userProfile } = params;
  const semantics = classifyExerciseSemantics(resolvedVariant);
  const volumeSemantics: 'ponderable' | 'non_ponderable' =
    semantics.isWeightedVolumeEligible ? 'ponderable' : 'non_ponderable';

  let recordedVolumeKg = 0;
  if (semantics.isWeightedVolumeEligible && completedSets.length > 0) {
    const rawVolume = completedSets.reduce(
      (sum, set) =>
        sum +
        getEffectiveSetVolumeKg(
          logTarget,
          set.weight,
          set.reps,
          userProfile,
          resolvedVariant
        ),
      0
    );
    recordedVolumeKg = semantics.isDynamicBodyweightStrength
      ? Math.round(rawVolume)
      : Math.round(rawVolume * 10) / 10;
  }

  const usedBodyweightBiomechanics =
    semantics.isDynamicBodyweightStrength && completedSets.some(s => s.reps > 0);

  const snapshot: ResolvedExerciseSemanticSnapshot = {
    formulaVersion: 1,
    variantResolved: true,
    volumeSemantics,
    metricKind: semantics.metricKind,
    defaultUnit: semantics.defaultUnit,
    is1RmEligible: semantics.is1RmEligible,
    isProgressionEligible: semantics.isProgressionEligible,
    isWeightedVolumeEligible: semantics.isWeightedVolumeEligible,
    isDynamicBodyweightStrength: semantics.isDynamicBodyweightStrength,
    recordedVolumeKg
  };

  if (typeof resolvedVariant.id === 'string' && resolvedVariant.id.trim().length > 0) {
    snapshot.resolvedVariantId = resolvedVariant.id;
  }
  if (resolvedVariant.category !== undefined) {
    snapshot.category = resolvedVariant.category;
  }
  if (resolvedVariant.equipment !== undefined) {
    snapshot.equipment = resolvedVariant.equipment;
  }
  if (
    typeof resolvedVariant.parentPattern === 'string' &&
    resolvedVariant.parentPattern.trim().length > 0
  ) {
    snapshot.parentPattern = resolvedVariant.parentPattern;
  }
  if (usedBodyweightBiomechanics) {
    const bio = getEffectiveBiometricsUsed(userProfile);
    snapshot.bodyweightKgUsed = bio.bodyweightKgUsed;
    snapshot.heightCmUsed = bio.heightCmUsed;
  }

  return snapshot;
}

export function buildExerciseSemanticSnapshot(params: {
  item: Pick<ExerciseLogItem, 'variantId' | 'variantName' | 'sets'>;
  variants: ExerciseVariant[];
  userProfile: CardioUserProfile;
}): ExerciseSemanticSnapshot {
  const { item, variants, userProfile } = params;
  const resolvedVariant = resolveVariantForSemantics(
    item.variantId,
    item.variantName,
    variants
  );
  if (!resolvedVariant) {
    return buildUnresolvedSemanticSnapshot();
  }

  const completedSets = (item.sets || [])
    .filter(s => s.completed === true)
    .map(s => ({
      weight: Math.max(0, Number.isFinite(s.actualWeight) ? s.actualWeight : 0),
      reps: Math.max(0, Number.isFinite(s.actualReps) ? s.actualReps : 0)
    }));

  return buildResolvedSemanticSnapshot({
    logTarget: { variantId: item.variantId, variantName: item.variantName },
    resolvedVariant,
    completedSets,
    userProfile
  });
}

export function buildManualSemanticSnapshot(params: {
  variantId: string;
  variantName: string;
  resolvedVariant: Partial<ExerciseVariant> | null;
  weightKg: number;
  reps: number;
  userProfile: CardioUserProfile;
}): ExerciseSemanticSnapshot {
  const { variantId, variantName, resolvedVariant, weightKg, reps, userProfile } = params;
  if (!resolvedVariant) {
    return buildUnresolvedSemanticSnapshot();
  }

  const cleanWeight = Math.max(0, Number.isFinite(weightKg) ? weightKg : 0);
  const cleanReps = Math.max(0, Math.round(Number.isFinite(reps) ? reps : 0));

  return buildResolvedSemanticSnapshot({
    logTarget: { variantId, variantName },
    resolvedVariant,
    completedSets: [{ weight: cleanWeight, reps: cleanReps }],
    userProfile
  });
}
