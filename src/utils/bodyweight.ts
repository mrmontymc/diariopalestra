import {
  CardioUserProfile,
  ExerciseLogItem,
  ExerciseVariant
} from '../types/workout';
import { getSavedUserProfile } from './calorieCalculator';
import {
  classifyExerciseSemantics,
  isDynamicBodyweightStrengthName
} from './exerciseSemantics';

export interface BodyweightBiomechanics {
  isBodyweight: boolean;
  isIsometric: boolean;
  ratio: number;
  bodyMassMovedKg: number;
  extraWeightKg: number;
  effectiveLoadKg: number;
  statureWorkFactor: number;
  mechanicalLoadPerRepKg: number;
}

const MACHINE_OR_EXTERNAL_EXCLUSIONS = [
  'leg_extension',
  'leg_curl',
  'leg extension',
  'leg curl',
  'lat machine',
  'lat_machine',
  'pulley',
  'cable',
  'cavi',
  'bilanciere',
  'barbell',
  'manubri',
  'manubrio',
  'dumbbell',
  'kettlebell',
  'macchina',
  'pressa',
  'leg press',
  'smith',
  'multipower',
  'thruster',
  'snatch',
  'clean',
  'jerk',
  'wall ball',
  'med ball',
  'rowing',
  'ski erg',
  'skierg',
  'air bike',
  'assault bike',
  'echo bike',
  'bikeerg',
  'vogatore',
  'rowerg',
  'concept2',
  'tapis',
  'treadmill',
  'skillmill',
  'air runner',
  'air_runner',
  'corsa',
  'shuttle run',
  'shuttle_run',
  'navetta',
  'jump rope',
  'jump_rope',
  'double under',
  'salto con la corda'
];

const BODYWEIGHT_KEYWORDS = [
  'trazioni',
  'pull-up',
  'pullup',
  'pull up',
  'chin-up',
  'chinup',
  'chin up',
  'muscle-up',
  'muscle up',
  'push-up',
  'pushup',
  'push up',
  'piegamenti',
  'flessioni',
  'dip_panche',
  'dip alle panche',
  'dip alle parallele',
  'dips',
  'parallele',
  'ring dip',
  'air squat',
  'air_squat',
  'pistol squat',
  'plank',
  'sit-up',
  'sit_up',
  'sit up',
  'v-up',
  'v_up',
  'v up',
  'toes to bar',
  'toes_to_bar',
  't2b',
  'knee to elbows',
  'knee_to_elbows',
  'k2e',
  'knee raise',
  'knee_raise',
  'australian row',
  'australian_row',
  'ring row',
  'inverted row',
  'burpee',
  'box jump',
  'box_jump',
  'box step',
  'hspu',
  'handstand',
  'rope climb',
  'mountain climber',
  'jumping jack',
  'flutter kick',
  'back extension',
  'hyperextension',
  'crunch',
  'hollow',
  'affondi a corpo libero'
];

function isExplicitlyExternalOrMachine(text: string): boolean {
  const lower = text.toLowerCase();
  if (lower.includes('dip alle panche') || lower.includes('dip_panche')) return false;
  if (lower.includes('burpees over bar') || lower.includes('burpees_over_bar')) return false;
  if (lower.includes('toes to bar') || lower.includes('toes_to_bar')) return false;
  if (lower.includes('trazioni alla sbarra') || lower.includes('trazioni_sbarra')) return false;
  if (lower.includes('squat con fermo') || lower.includes('air squat')) return false;
  return MACHINE_OR_EXTERNAL_EXCLUSIONS.some(token => lower.includes(token));
}

export function isBodyweightExerciseName(nameOrId: string): boolean {
  const lower = (nameOrId || '').trim().toLowerCase();
  if (!lower) return false;
  if (isExplicitlyExternalOrMachine(lower)) return false;
  return BODYWEIGHT_KEYWORDS.some(kw => lower.includes(kw));
}

export function isBodyweightVariant(
  variant?: Partial<ExerciseVariant> | null
): boolean {
  if (!variant) return false;
  const id = (variant.id || '').toLowerCase();
  const name = (variant.name || '').toLowerCase();
  const combined = `${id} ${name}`;

  if (
    variant.category === 'cardio' ||
    variant.parentPattern === 'cardio' ||
    variant.equipment === 'air_bike' ||
    variant.equipment === 'skierg' ||
    variant.equipment === 'vogatore' ||
    variant.equipment === 'tapis_roulant'
  ) {
    return false;
  }

  if (
    id === 'leg_extension' ||
    id === 'leg_curl' ||
    name.includes('leg extension') ||
    name.includes('leg curl') ||
    isExplicitlyExternalOrMachine(combined)
  ) {
    return false;
  }

  if (
    variant.equipment === 'corpo libero' ||
    variant.equipment === 'sbarra' ||
    variant.equipment === 'box_plyo'
  ) {
    return true;
  }

  return isBodyweightExerciseName(combined);
}

export function isBodyweightLog(
  log: Pick<ExerciseLogItem, 'variantId' | 'variantName'>,
  variant?: Partial<ExerciseVariant> | null
): boolean {
  if (variant) return isBodyweightVariant(variant);
  return isBodyweightExerciseName(`${log.variantId || ''} ${log.variantName || ''}`);
}

/**
 * Biomechanical fraction of athlete total body mass actively displaced during the lift.
 */
export function getBodyweightRatio(idOrName: string): number {
  const s = (idOrName || '').toLowerCase();

  if (
    s.includes('trazioni') ||
    s.includes('pull-up') ||
    s.includes('pullup') ||
    s.includes('pull up') ||
    s.includes('chin-up') ||
    s.includes('chinup') ||
    s.includes('chin up') ||
    s.includes('muscle') ||
    s.includes('hspu') ||
    s.includes('handstand') ||
    s.includes('rope climb') ||
    s.includes('parallele') ||
    s.includes('ring dip')
  ) {
    return 0.95;
  }

  if (
    s.includes('corsa') ||
    s.includes('run') ||
    s.includes('sprint') ||
    s.includes('shuttle') ||
    s.includes('double under') ||
    s.includes('jump_rope')
  ) {
    return 1.0;
  }

  if (s.includes('burpee') || s.includes('box jump') || s.includes('box_jump') || s.includes('pistol')) {
    return 0.88;
  }

  if (s.includes('air squat') || s.includes('air_squat') || s.includes('affondi') || s.includes('lunge') || s.includes('box step')) {
    return 0.78;
  }

  if (s.includes('piedi rialzati') || s.includes('decline')) {
    return 0.75;
  }

  if (s.includes('dip')) {
    return 0.72;
  }

  if (s.includes('push-up') || s.includes('pushup') || s.includes('push_up') || s.includes('push up') || s.includes('piegamenti') || s.includes('flessioni')) {
    return 0.65;
  }

  if (s.includes('australian') || s.includes('ring row') || s.includes('inverted row')) {
    return 0.62;
  }

  if (
    s.includes('toes to bar') ||
    s.includes('toes_to_bar') ||
    s.includes('t2b') ||
    s.includes('knee to elbows') ||
    s.includes('knee_to_elbows') ||
    s.includes('k2e') ||
    s.includes('knee raise') ||
    s.includes('knee_raise') ||
    s.includes('sit-up') ||
    s.includes('sit_up') ||
    s.includes('sit up') ||
    s.includes('v-up') ||
    s.includes('v_up') ||
    s.includes('v up') ||
    s.includes('back extension') ||
    s.includes('flutter') ||
    s.includes('crunch') ||
    s.includes('hollow')
  ) {
    return 0.55;
  }

  if (s.includes('plank')) {
    return 0.52;
  }

  return 0.7;
}

/**
 * Stature displacement / lever-arm factor anchored around 175 cm.
 * Taller athletes move center of mass across a larger range per repetition.
 */
export function getStatureWorkFactor(profile?: CardioUserProfile): number {
  const p = profile || getSavedUserProfile();
  const heightCm = Number.isFinite(p.heightCm) && p.heightCm > 100 ? p.heightCm : 175;
  const raw = heightCm / 175;
  return Math.round(Math.max(0.88, Math.min(1.16, raw)) * 1000) / 1000;
}

export function getBodyweightBiomechanics(
  variantOrName: Partial<ExerciseVariant> | string | null | undefined,
  extraWeightKg = 0,
  profile?: CardioUserProfile
): BodyweightBiomechanics {
  const p = profile || getSavedUserProfile();
  const safeExtra = Math.max(0, Number(extraWeightKg) || 0);
  const statureWorkFactor = getStatureWorkFactor(p);

  if (!variantOrName) {
    return {
      isBodyweight: false,
      isIsometric: false,
      ratio: 0,
      bodyMassMovedKg: 0,
      extraWeightKg: safeExtra,
      effectiveLoadKg: safeExtra,
      statureWorkFactor,
      mechanicalLoadPerRepKg: safeExtra
    };
  }

  const isBw =
    typeof variantOrName === 'string'
      ? isBodyweightExerciseName(variantOrName)
      : isBodyweightVariant(variantOrName);

  const label =
    typeof variantOrName === 'string'
      ? variantOrName
      : `${variantOrName.id || ''} ${variantOrName.name || ''}`;
  const isIsometric =
    (typeof variantOrName !== 'string' && variantOrName.defaultUnit === 'secondi') ||
    label.toLowerCase().includes('plank');

  if (!isBw) {
    return {
      isBodyweight: false,
      isIsometric,
      ratio: 0,
      bodyMassMovedKg: 0,
      extraWeightKg: safeExtra,
      effectiveLoadKg: safeExtra,
      statureWorkFactor: 1,
      mechanicalLoadPerRepKg: safeExtra
    };
  }

  const ratio = getBodyweightRatio(label);
  const weightKg = Number.isFinite(p.weightKg) && p.weightKg > 30 ? p.weightKg : 75;
  const bodyMassMovedKg = Math.round(weightKg * ratio * 10) / 10;
  const effectiveLoadKg = Math.round((bodyMassMovedKg + safeExtra) * 10) / 10;
  const mechanicalLoadPerRepKg = Math.round(effectiveLoadKg * statureWorkFactor * 10) / 10;

  return {
    isBodyweight: true,
    isIsometric,
    ratio,
    bodyMassMovedKg,
    extraWeightKg: safeExtra,
    effectiveLoadKg,
    statureWorkFactor,
    mechanicalLoadPerRepKg
  };
}

/**
 * Total set volume (kg) for ponderable exercises (external kg/kg_lato and dynamic bodyweight strength).
 * Excludes cardio, isometric holds, carries, med-ball reps, non-ponderable functional/core, and unresolved logs.
 */
export function getEffectiveSetVolumeKg(
  logOrVariant: Pick<ExerciseLogItem, 'variantId' | 'variantName'> | Partial<ExerciseVariant> | string,
  extraOrActualWeightKg: number,
  repsOrSeconds: number,
  profile?: CardioUserProfile,
  resolvedVariant?: Partial<ExerciseVariant> | null
): number {
  if (
    typeof repsOrSeconds !== 'number' ||
    !Number.isFinite(repsOrSeconds) ||
    repsOrSeconds <= 0 ||
    typeof extraOrActualWeightKg !== 'number' ||
    !Number.isFinite(extraOrActualWeightKg) ||
    extraOrActualWeightKg < 0
  ) {
    return 0;
  }
  const safeReps = repsOrSeconds;
  const safeWeight = extraOrActualWeightKg;

  if (resolvedVariant) {
    const semantics = classifyExerciseSemantics(resolvedVariant);
    if (!semantics.isWeightedVolumeEligible) {
      return 0;
    }
    if (semantics.isDynamicBodyweightStrength) {
      const bio = getBodyweightBiomechanics(resolvedVariant, safeWeight, profile);
      return Math.round(bio.effectiveLoadKg * safeReps * bio.statureWorkFactor);
    }
    return Math.round(safeWeight * safeReps * 10) / 10;
  }

  if (typeof logOrVariant === 'string') {
    const sem = classifyExerciseSemantics({ name: logOrVariant });
    if (sem.isCardio || sem.isIsometric || sem.isCarry || sem.isMedBallReps) {
      return 0;
    }
    if (isBodyweightExerciseName(logOrVariant)) {
      if (!isDynamicBodyweightStrengthName(logOrVariant)) {
        return 0;
      }
      const bio = getBodyweightBiomechanics(logOrVariant, safeWeight, profile);
      return Math.round(bio.effectiveLoadKg * safeReps * bio.statureWorkFactor);
    }
    return Math.round(safeWeight * safeReps * 10) / 10;
  }

  if (!('variantId' in logOrVariant)) {
    const semantics = classifyExerciseSemantics(logOrVariant);
    if (!semantics.isWeightedVolumeEligible) {
      return 0;
    }
    if (semantics.isDynamicBodyweightStrength) {
      const bio = getBodyweightBiomechanics(logOrVariant, safeWeight, profile);
      return Math.round(bio.effectiveLoadKg * safeReps * bio.statureWorkFactor);
    }
    return Math.round(safeWeight * safeReps * 10) / 10;
  }

  // ExerciseLogItem privo di variante risolta: non promuovere automaticamente a kg
  return 0;
}

/**
 * Athlete-aware Epley 1RM: on bodyweight exercises uses (bodyMassMovedKg + ballastKg) as load.
 */
export function estimateBodyweightAware1RM(
  variantOrName: Partial<ExerciseVariant> | string | null | undefined,
  extraOrExternalWeightKg: number,
  reps: number,
  profile?: CardioUserProfile
): number {
  if (
    typeof reps !== 'number' ||
    !Number.isFinite(reps) ||
    reps <= 0 ||
    typeof extraOrExternalWeightKg !== 'number' ||
    !Number.isFinite(extraOrExternalWeightKg) ||
    extraOrExternalWeightKg < 0
  ) {
    return 0;
  }
  const safeReps = reps;

  const bio = getBodyweightBiomechanics(variantOrName, extraOrExternalWeightKg, profile);
  const totalLoadKg = bio.isBodyweight ? bio.effectiveLoadKg : extraOrExternalWeightKg;
  if (totalLoadKg <= 0) return 0;
  if (safeReps === 1) return Math.round(totalLoadKg * 10) / 10;
  return Math.round(totalLoadKg * (1 + safeReps / 30) * 10) / 10;
}
