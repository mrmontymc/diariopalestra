import {
  CardioUserProfile,
  EquipmentType,
  ExerciseCategory,
  ExerciseMetricKind,
  ExerciseVariant,
  ExerciseVariantStats,
  MuscleGroup
} from '../types/workout';
import { INITIAL_EXERCISE_VARIANTS } from '../data/defaultVariants';
import { estimateBodyweightAware1RM } from './bodyweight';

export type { ExerciseMetricKind };

const BUILTIN_VARIANT_ID_SET = new Set<string>(
  INITIAL_EXERCISE_VARIANTS.map(variant => variant.id)
);

/**
 * Classificazione canonica built-in vs custom basata esclusivamente sull'appartenenza
 * dell'ID a INITIAL_EXERCISE_VARIANTS (indipendente da parentPattern, isDefaultInPdf o prefissi).
 */
export function isBuiltInVariantId(variantId: string | null | undefined): boolean {
  if (typeof variantId !== 'string') return false;
  return BUILTIN_VARIANT_ID_SET.has(variantId.trim());
}

export function isCustomVariant(
  variant: Pick<ExerciseVariant, 'id'> | null | undefined
): boolean {
  if (!variant || typeof variant.id !== 'string' || variant.id.trim().length === 0) {
    return false;
  }
  return !BUILTIN_VARIANT_ID_SET.has(variant.id.trim());
}

export function isVariantArchived(
  variant: Pick<ExerciseVariant, 'isArchived'> | null | undefined
): boolean {
  return variant?.isArchived === true;
}

export function stripArchivedMetadataForBuiltIn(variant: ExerciseVariant): ExerciseVariant {
  if (!isBuiltInVariantId(variant.id)) return variant;
  if (variant.isArchived === undefined && variant.archivedAt === undefined) {
    return variant;
  }
  const { isArchived: _removedArchived, archivedAt: _removedAt, ...clean } = variant;
  return clean;
}

export interface VariantProgressionPreset {
  id: string;
  label: string;
  rule: string;
  stepKg: number;
}

export const VARIANT_PROGRESSION_PRESETS: VariantProgressionPreset[] = [
  {
    id: 'forza_lineare',
    label: 'Forza Lineare',
    rule: 'Chiudi tutte le serie target con margine di 1-2 rip pulite, poi aggiungi il passo indicato.',
    stepKg: 2.5
  },
  {
    id: 'ipertrofia_doppia',
    label: 'Doppia Progressione',
    rule: 'Porta tutte le serie al limite alto del range di ripetizioni, poi aumenta il carico e riparti dal minimo.',
    stepKg: 2.0
  },
  {
    id: 'metabolico_rpe',
    label: 'Metabolico RPE 7-8',
    rule: 'Mantieni esecuzione fluida e recupero breve; aumenta il carico solo se tutte le serie restano sotto RPE 8.',
    stepKg: 2.0
  },
  {
    id: 'densita',
    label: 'Densità / Ripetizioni',
    rule: 'Aumenta le ripetizioni o riduci i tempi di recupero prima di incrementare il carico esterno.',
    stepKg: 2.5
  }
];

export const VARIANT_CATEGORY_DEFAULTS: Record<
  ExerciseCategory,
  { equipment: EquipmentType; unit: ExerciseVariant['defaultUnit']; step: number; muscle: MuscleGroup }
> = {
  fondamentale: { equipment: 'bilanciere', unit: 'kg', step: 2.5, muscle: 'gambe' },
  accessorio: { equipment: 'manubri', unit: 'kg_lato', step: 2.0, muscle: 'petto' },
  metabolico: { equipment: 'kettlebell', unit: 'kg', step: 2.0, muscle: 'full' },
  braccia: { equipment: 'manubri', unit: 'kg_lato', step: 1.0, muscle: 'braccia' },
  core: { equipment: 'corpo libero', unit: 'secondi', step: 5.0, muscle: 'core' },
  funzionale: { equipment: 'kettlebell', unit: 'kg', step: 4.0, muscle: 'full' },
  cardio: { equipment: 'vogatore', unit: 'calorie', step: 5.0, muscle: 'full' }
};

export function resolvePositiveStepForPreset(params: {
  preset: VariantProgressionPreset;
  defaultUnit: ExerciseVariant['defaultUnit'];
  equipment: EquipmentType;
  category: ExerciseCategory;
  name?: string;
}): number {
  const { preset, defaultUnit, equipment, category, name } = params;
  if (defaultUnit !== 'kg' && defaultUnit !== 'kg_lato') {
    return getSuggestedProgressionStepForForm({ equipment, category, defaultUnit, name });
  }
  if (defaultUnit === 'kg_lato') {
    return preset.stepKg === 2.5 ? 2.0 : Math.max(0.5, preset.stepKg);
  }
  return Number.isFinite(preset.stepKg) && preset.stepKg > 0
    ? preset.stepKg
    : getSuggestedProgressionStepForForm({ equipment, category, defaultUnit, name });
}

export type ExerciseUnitLabel = 'kg' | 'kg/lato' | 'rip' | 's' | 'm' | 'cal';
export type ExerciseExternalUnitLabel = 'kg' | 'kg/lato' | 'm' | 'cal' | 'rip';

export interface ExerciseSemanticProfile {
  metricKind: ExerciseMetricKind;
  defaultUnit: ExerciseVariant['defaultUnit'];
  unitLabel: ExerciseUnitLabel;
  displayExternalUnit: ExerciseExternalUnitLabel;
  hasVerifiableMetadata: boolean;
  isCardio: boolean;
  isCarry: boolean;
  isIsometric: boolean;
  isBodyweight: boolean;
  isDynamicBodyweightStrength: boolean;
  isMedBallReps: boolean;
  isNonPonderableFunctionalOrCore: boolean;
  is1RmEligible: boolean;
  isProgressionEligible: boolean;
  isWeightedVolumeEligible: boolean;
  supportsBodyweightBiomechanicsInUi: boolean;
}

const CARDIO_EQUIPMENTS = new Set<string>([
  'air_bike',
  'skierg',
  'vogatore',
  'tapis_roulant'
]);

const EXTERNAL_WEIGHTED_EQUIPMENTS = new Set<string>([
  'bilanciere',
  'manubri',
  'kettlebell',
  'cavi',
  'panca'
]);

const BODYWEIGHT_EQUIPMENTS = new Set<string>([
  'corpo libero',
  'sbarra',
  'box_plyo'
]);

const DYNAMIC_BW_STRENGTH_PATTERNS = new Set<string>([
  'pullup',
  'pushup',
  'bench',
  'triceps',
  'dips',
  'row',
  'squat',
  'squat_leggero'
]);

const EXPLICIT_MACHINE_EXCLUSIONS = [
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
  'multipower'
];

const CARDIO_NAME_TOKENS = [
  'vogatore',
  'rowerg',
  'concept2',
  'air bike',
  'air_bike',
  'assault bike',
  'echo bike',
  'bikeerg',
  'skierg',
  'ski erg',
  'tapis',
  'treadmill',
  'skillmill',
  'air runner',
  'air_runner',
  'shuttle run',
  'shuttle_run',
  'navetta',
  'jump rope',
  'jump_rope',
  'salto con la corda',
  'double under',
  'corsa'
];

const CARRY_NAME_TOKENS = [
  'farmer walk',
  'farmer_walk',
  'suitcase carry',
  'rack walk',
  'bear hug carry',
  'dball_carry',
  'sandbag carry'
];

const ISOMETRIC_NAME_TOKENS = [
  'plank',
  'wall sit',
  'wall_sit',
  'hollow hold',
  'hollow_hold',
  'isometric',
  'iso hold',
  'l-sit',
  'dead hang'
];

const MED_BALL_REPS_TOKENS = [
  'wall ball',
  'wall_ball',
  'slam ball',
  'slam_ball'
];

const NON_PONDERABLE_PLYO_CONDITIONING_TOKENS = [
  'burpee',
  'box jump',
  'box_jump',
  'box step',
  'mountain climber',
  'jumping jack',
  'battle rope'
];

const NON_PONDERABLE_CORE_TOKENS = [
  'sit-up',
  'sit_up',
  'sit up',
  'v-up',
  'v_up',
  'v up',
  'toes to bar',
  'toes-to-bar',
  'toes_to_bar',
  't2b',
  'knee to elbows',
  'knee-to-elbows',
  'knee_to_elbows',
  'knees to elbows',
  'k2e',
  'knee raise',
  'knee_raise',
  'crunch',
  'flutter kick',
  'hollow',
  'leg raise'
];

const NON_PONDERABLE_PLYO_CORE_TOKENS = [
  ...NON_PONDERABLE_PLYO_CONDITIONING_TOKENS,
  ...NON_PONDERABLE_CORE_TOKENS
];

const DYNAMIC_BW_STRENGTH_NAME_TOKENS = [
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
  'dip',
  'australian row',
  'australian_row',
  'ring row',
  'inverted row',
  'pistol squat',
  'air squat',
  'air_squat',
  'hspu',
  'handstand push'
];

function containsToken(text: string, tokens: string[]): boolean {
  return tokens.some(t => text.includes(t));
}

function isExplicitlyExternalMachineText(text: string): boolean {
  if (
    text.includes('dip alle panche') ||
    text.includes('dip tra panche') ||
    text.includes('dip_panche') ||
    text.includes('trazioni alla sbarra') ||
    text.includes('trazioni_sbarra') ||
    text.includes('burpees over bar') ||
    text.includes('burpees_over_bar') ||
    text.includes('toes to bar') ||
    text.includes('toes_to_bar') ||
    text.includes('toes-to-bar') ||
    text.includes('air squat') ||
    text.includes('air_squat')
  ) {
    return false;
  }
  return containsToken(text, EXPLICIT_MACHINE_EXCLUSIONS);
}

export function getSemanticUnitLabel(defaultUnit: ExerciseVariant['defaultUnit'] = 'kg'): ExerciseUnitLabel {
  switch (defaultUnit) {
    case 'kg_lato':
      return 'kg/lato';
    case 'secondi':
      return 's';
    case 'calorie':
      return 'cal';
    case 'metri':
      return 'm';
    case 'ripetizioni':
      return 'rip';
    case 'kg':
    default:
      return 'kg';
  }
}

export function getExternalDisplayUnit(defaultUnit: ExerciseVariant['defaultUnit'] = 'kg'): ExerciseExternalUnitLabel {
  switch (defaultUnit) {
    case 'kg_lato':
      return 'kg/lato';
    case 'calorie':
      return 'cal';
    case 'metri':
      return 'm';
    case 'ripetizioni':
      return 'rip';
    case 'secondi':
    case 'kg':
    default:
      return 'kg';
  }
}

/**
 * Classificatore semantico unico per IronTrack (C.5).
 * Priorità assoluta ai metadati strutturati di ExerciseVariant (`category`, `defaultUnit`,
 * `parentPattern`, `equipment`) e solo fallback prudenziale sul nome/ID se incompleti.
 */
export function classifyExerciseSemantics(
  variant?: Partial<ExerciseVariant> | null
): ExerciseSemanticProfile {
  if (!variant) {
    return {
      metricKind: 'bodyweight_non_ponderable',
      defaultUnit: 'ripetizioni',
      unitLabel: 'rip',
      displayExternalUnit: 'rip',
      hasVerifiableMetadata: false,
      isCardio: false,
      isCarry: false,
      isIsometric: false,
      isBodyweight: false,
      isDynamicBodyweightStrength: false,
      isMedBallReps: false,
      isNonPonderableFunctionalOrCore: true,
      is1RmEligible: false,
      isProgressionEligible: false,
      isWeightedVolumeEligible: false,
      supportsBodyweightBiomechanicsInUi: false
    };
  }

  const id = (variant.id || '').trim().toLowerCase();
  const name = (variant.name || '').trim().toLowerCase();
  const combined = `${id} ${name}`.trim();
  const equipment = variant.equipment || '';
  const category = variant.category;
  const parentPattern = (variant.parentPattern || '').trim().toLowerCase();
  const defaultUnit: ExerciseVariant['defaultUnit'] = variant.defaultUnit || 'kg';
  const hasVerifiableMetadata = Boolean(
    variant.defaultUnit ||
      (variant.equipment && (variant.category || variant.parentPattern))
  );

  const unitLabel = getSemanticUnitLabel(defaultUnit);
  const displayExternalUnit = getExternalDisplayUnit(defaultUnit);

  // 1. Cardio (categoria, equipment cardio, pattern o parole chiave cardio esplicite)
  const isCardio =
    category === 'cardio' ||
    parentPattern === 'cardio' ||
    CARDIO_EQUIPMENTS.has(equipment) ||
    containsToken(combined, CARDIO_NAME_TOKENS);

  if (isCardio) {
    return {
      metricKind: 'cardio',
      defaultUnit: variant.defaultUnit || 'calorie',
      unitLabel: getSemanticUnitLabel(variant.defaultUnit || 'calorie'),
      displayExternalUnit: getExternalDisplayUnit(variant.defaultUnit || 'calorie'),
      hasVerifiableMetadata,
      isCardio: true,
      isCarry: false,
      isIsometric: false,
      isBodyweight: false,
      isDynamicBodyweightStrength: false,
      isMedBallReps: false,
      isNonPonderableFunctionalOrCore: false,
      is1RmEligible: false,
      isProgressionEligible: false,
      isWeightedVolumeEligible: false,
      supportsBodyweightBiomechanicsInUi: false
    };
  }

  // 2. Carry / Farmer walk
  const isCarry =
    parentPattern === 'carry' ||
    containsToken(combined, CARRY_NAME_TOKENS) ||
    /\bcarry\b/.test(combined);

  if (isCarry) {
    return {
      metricKind: 'carry',
      defaultUnit,
      unitLabel,
      displayExternalUnit,
      hasVerifiableMetadata,
      isCardio: false,
      isCarry: true,
      isIsometric: false,
      isBodyweight: false,
      isDynamicBodyweightStrength: false,
      isMedBallReps: false,
      isNonPonderableFunctionalOrCore: true,
      is1RmEligible: false,
      isProgressionEligible: false,
      isWeightedVolumeEligible: false,
      supportsBodyweightBiomechanicsInUi: false
    };
  }

  // Detect bodyweight equipment/name (excluding external/machine equipment)
  const explicitMachine = isExplicitlyExternalMachineText(combined);
  const hasExternalEquipment = EXTERNAL_WEIGHTED_EQUIPMENTS.has(equipment) || equipment === 'med_ball';
  const hasBwEquipment = BODYWEIGHT_EQUIPMENTS.has(equipment);
  const hasNonPonderableToken = containsToken(combined, NON_PONDERABLE_PLYO_CORE_TOKENS);
  const hasDynamicBwToken = containsToken(combined, DYNAMIC_BW_STRENGTH_NAME_TOKENS);
  const hasIsoToken = containsToken(combined, ISOMETRIC_NAME_TOKENS);

  const isBodyweight =
    !explicitMachine &&
    (hasBwEquipment ||
      (!hasExternalEquipment && (hasDynamicBwToken || hasNonPonderableToken || hasIsoToken)));

  // 3. Isometrici (`defaultUnit: 'secondi'` o hold isometrici espliciti)
  const isIsometric = defaultUnit === 'secondi' || hasIsoToken;
  if (isIsometric) {
    return {
      metricKind: 'isometric',
      defaultUnit: variant.defaultUnit || 'secondi',
      unitLabel: getSemanticUnitLabel(variant.defaultUnit || 'secondi'),
      displayExternalUnit: 'kg',
      hasVerifiableMetadata,
      isCardio: false,
      isCarry: false,
      isIsometric: true,
      isBodyweight,
      isDynamicBodyweightStrength: false,
      isMedBallReps: false,
      isNonPonderableFunctionalOrCore: true,
      is1RmEligible: false,
      isProgressionEligible: false,
      isWeightedVolumeEligible: false,
      supportsBodyweightBiomechanicsInUi: isBodyweight
    };
  }

  // 4. Med-ball a ripetizioni & lanci (`wall_ball`, `slam_ball`)
  const isMedBallReps =
    (equipment === 'med_ball' && (variant.defaultUnit === 'ripetizioni' || !variant.defaultUnit)) ||
    containsToken(combined, MED_BALL_REPS_TOKENS);

  if (isMedBallReps) {
    return {
      metricKind: 'med_ball_reps',
      defaultUnit: variant.defaultUnit || 'ripetizioni',
      unitLabel: getSemanticUnitLabel(variant.defaultUnit || 'ripetizioni'),
      displayExternalUnit: 'rip',
      hasVerifiableMetadata,
      isCardio: false,
      isCarry: false,
      isIsometric: false,
      isBodyweight: false,
      isDynamicBodyweightStrength: false,
      isMedBallReps: true,
      isNonPonderableFunctionalOrCore: true,
      is1RmEligible: false,
      isProgressionEligible: false,
      isWeightedVolumeEligible: false,
      supportsBodyweightBiomechanicsInUi: false
    };
  }

  // 5. Unità non ponderabili residue (`metri`, `calorie`)
  if (variant.defaultUnit === 'metri' || variant.defaultUnit === 'calorie') {
    return {
      metricKind: 'cardio',
      defaultUnit,
      unitLabel,
      displayExternalUnit,
      hasVerifiableMetadata,
      isCardio: false,
      isCarry: false,
      isIsometric: false,
      isBodyweight,
      isDynamicBodyweightStrength: false,
      isMedBallReps: false,
      isNonPonderableFunctionalOrCore: true,
      is1RmEligible: false,
      isProgressionEligible: false,
      isWeightedVolumeEligible: false,
      supportsBodyweightBiomechanicsInUi: false
    };
  }

  // 6. Corpo libero (distingue strettamente forza dinamica BW da plyo/conditioning/core/ambiguo)
  if (isBodyweight) {
    const isPlyoOrCoreOrConditioning =
      equipment === 'box_plyo' ||
      category === 'core' ||
      parentPattern === 'core' ||
      hasNonPonderableToken;

    const hasStrengthPattern = DYNAMIC_BW_STRENGTH_PATTERNS.has(parentPattern);
    const isDynamicBodyweightStrength =
      !isPlyoOrCoreOrConditioning &&
      hasVerifiableMetadata &&
      (hasStrengthPattern || hasDynamicBwToken);

    if (isDynamicBodyweightStrength) {
      return {
        metricKind: 'bodyweight_dynamic_strength',
        defaultUnit,
        unitLabel,
        displayExternalUnit: 'kg',
        hasVerifiableMetadata,
        isCardio: false,
        isCarry: false,
        isIsometric: false,
        isBodyweight: true,
        isDynamicBodyweightStrength: true,
        isMedBallReps: false,
        isNonPonderableFunctionalOrCore: false,
        is1RmEligible: true,
        isProgressionEligible: false,
        isWeightedVolumeEligible: true,
        supportsBodyweightBiomechanicsInUi: true
      };
    }

    return {
      metricKind: 'bodyweight_non_ponderable',
      defaultUnit,
      unitLabel,
      displayExternalUnit: 'rip',
      hasVerifiableMetadata,
      isCardio: false,
      isCarry: false,
      isIsometric: false,
      isBodyweight: true,
      isDynamicBodyweightStrength: false,
      isMedBallReps: false,
      isNonPonderableFunctionalOrCore: true,
      is1RmEligible: false,
      isProgressionEligible: false,
      isWeightedVolumeEligible: false,
      supportsBodyweightBiomechanicsInUi: false
    };
  }

  // 7. Carichi esterni (`kg` o `kg_lato`) — richiedono metadata verificabile (`defaultUnit`)
  const hasExplicitWeightedUnit =
    variant.defaultUnit === 'kg' || variant.defaultUnit === 'kg_lato';
  const hasPlyoOrConditioningToken = containsToken(
    combined,
    NON_PONDERABLE_PLYO_CONDITIONING_TOKENS
  );
  // Esercizi core su macchina/cavi/manubri (es. "Crunch ai cavi") con carico esplicito e attrezzo esterno
  const canTreatCoreAsExternallyWeighted =
    hasExplicitWeightedUnit && hasExternalEquipment && !hasBwEquipment && !hasPlyoOrConditioningToken;

  if (!hasExplicitWeightedUnit || (hasNonPonderableToken && !canTreatCoreAsExternallyWeighted)) {
    return {
      metricKind: 'bodyweight_non_ponderable',
      defaultUnit,
      unitLabel,
      displayExternalUnit: 'rip',
      hasVerifiableMetadata: false,
      isCardio: false,
      isCarry: false,
      isIsometric: false,
      isBodyweight: false,
      isDynamicBodyweightStrength: false,
      isMedBallReps: false,
      isNonPonderableFunctionalOrCore: true,
      is1RmEligible: false,
      isProgressionEligible: false,
      isWeightedVolumeEligible: false,
      supportsBodyweightBiomechanicsInUi: false
    };
  }

  const isPerSide = variant.defaultUnit === 'kg_lato';
  return {
    metricKind: isPerSide ? 'weighted_per_side' : 'weighted_bilateral',
    defaultUnit: variant.defaultUnit!,
    unitLabel,
    displayExternalUnit,
    hasVerifiableMetadata: true,
    isCardio: false,
    isCarry: false,
    isIsometric: false,
    isBodyweight: false,
    isDynamicBodyweightStrength: false,
    isMedBallReps: false,
    isNonPonderableFunctionalOrCore: false,
    is1RmEligible: true,
    isProgressionEligible: true,
    isWeightedVolumeEligible: true,
    supportsBodyweightBiomechanicsInUi: false
  };
}

export function isVariant1RmEligible(variant?: Partial<ExerciseVariant> | null): boolean {
  return classifyExerciseSemantics(variant).is1RmEligible;
}

export function isVariantProgressionEligible(variant?: Partial<ExerciseVariant> | null): boolean {
  return classifyExerciseSemantics(variant).isProgressionEligible;
}

export function isDynamicBodyweightStrengthVariant(variant?: Partial<ExerciseVariant> | null): boolean {
  return classifyExerciseSemantics(variant).isDynamicBodyweightStrength;
}

/**
 * Classifica nomi liberi (es. movimenti Metcon testuali) come forza dinamica a corpo libero,
 * escludendo cardio BW, isometrici, carry, med-ball e conditioning/core non ponderabili.
 */
export function isDynamicBodyweightStrengthName(nameOrId: string): boolean {
  const lower = (nameOrId || '').trim().toLowerCase();
  if (!lower) return false;
  if (
    containsToken(lower, CARDIO_NAME_TOKENS) ||
    containsToken(lower, CARRY_NAME_TOKENS) ||
    containsToken(lower, ISOMETRIC_NAME_TOKENS) ||
    containsToken(lower, MED_BALL_REPS_TOKENS) ||
    containsToken(lower, NON_PONDERABLE_PLYO_CORE_TOKENS) ||
    isExplicitlyExternalMachineText(lower)
  ) {
    return false;
  }
  return containsToken(lower, DYNAMIC_BW_STRENGTH_NAME_TOKENS);
}

export function getDefaultStepForUnit(
  defaultUnit: ExerciseVariant['defaultUnit'] = 'kg',
  isFondamentale = false
): number {
  switch (defaultUnit) {
    case 'calorie':
      return 5;
    case 'metri':
      return 50;
    case 'secondi':
      return 5;
    case 'kg_lato':
      return 2;
    case 'ripetizioni':
      return 2.5;
    case 'kg':
    default:
      return isFondamentale ? 2.5 : 2;
  }
}

/**
 * Calcola la stima 1RM storica canonica (0.1 kg) rispettando la semantica della variante.
 * Restituisce 0 per tutte le varianti non idonee all'Estimated 1RM.
 */
export function estimateSemanticHistorical1RM(
  variant: Partial<ExerciseVariant> | null | undefined,
  externalOrExtraWeightKg: number,
  reps: number,
  userProfile?: CardioUserProfile
): number {
  const semantics = classifyExerciseSemantics(variant);
  if (!semantics.is1RmEligible) return 0;

  if (
    typeof reps !== 'number' ||
    !Number.isFinite(reps) ||
    typeof externalOrExtraWeightKg !== 'number' ||
    !Number.isFinite(externalOrExtraWeightKg)
  ) {
    return 0;
  }

  const safeReps = Math.floor(reps);
  const safeWeight = externalOrExtraWeightKg;
  if (safeReps <= 0 || safeWeight < 0) return 0;

  if (semantics.isDynamicBodyweightStrength) {
    return estimateBodyweightAware1RM(variant, safeWeight, safeReps, userProfile);
  }

  if (safeWeight <= 0) return 0;
  if (safeReps === 1) return Math.round(safeWeight * 10) / 10;
  return Math.round(safeWeight * (1 + safeReps / 30) * 10) / 10;
}

/**
 * Resolve a Partial<ExerciseVariant> candidate using catalog first, then optional stats fallback.
 * If neither catalog nor usable stats provide verifiable ponderable metadata, returns null/incomplete
 * so callers fall back prudentially to non-eligible (0).
 */
export function resolveVariantForSemantics(
  variantId: string | undefined,
  variantName: string | undefined,
  variants: ExerciseVariant[],
  stats?: Pick<ExerciseVariantStats, 'variantId' | 'variantName'>
): Partial<ExerciseVariant> | null {
  const byId = variantId ? variants.find(v => v.id === variantId) : undefined;
  if (byId) return byId;

  const cleanName = (variantName || stats?.variantName || '').trim().toLowerCase();
  if (cleanName) {
    const byName = variants.find(v => v.name.toLowerCase().trim() === cleanName);
    if (byName) return byName;
  }

  return null;
}

export function getSuggestedProgressionStepForForm(params: {
  equipment: ExerciseVariant['equipment'];
  category: ExerciseCategoryFallback;
  defaultUnit: ExerciseVariant['defaultUnit'];
  name?: string;
}): number {
  const { equipment, defaultUnit } = params;
  if (defaultUnit === 'calorie') return 5;
  if (defaultUnit === 'metri') return 50;
  if (defaultUnit === 'secondi') return 5;
  if (defaultUnit === 'ripetizioni') return equipment === 'med_ball' ? 3 : 2.5;
  if (defaultUnit === 'kg_lato' || equipment === 'manubri') return 2;
  if (equipment === 'kettlebell') return 4;
  return 2.5;
}

type ExerciseCategoryFallback = ExerciseVariant['category'];

export function buildProgressionRuleForUnit(params: {
  defaultUnit: ExerciseVariant['defaultUnit'];
  stepValue: number;
  equipment: ExerciseVariant['equipment'];
}): string {
  const { defaultUnit, stepValue, equipment } = params;
  switch (defaultUnit) {
    case 'metri':
      return `Aumenta di ${stepValue} m o migliora il passo a target completato.`;
    case 'calorie':
      return `Aumenta di ${stepValue} cal o riduci il tempo a parità di calorie.`;
    case 'secondi':
      return 'Consolidata la tenuta target, aumenta la durata in secondi o applica zavorra.';
    case 'ripetizioni':
      if (equipment === 'med_ball') {
        return 'Mantieni ritmo e precisione sul bersaglio completando le ripetizioni target.';
      }
      return 'Completa tutte le ripetizioni target con forma pulita prima di aumentare difficoltà o carico.';
    case 'kg_lato':
      return `Passa al carico successivo (+${stepValue} kg/lato) al completamento delle serie target.`;
    case 'kg':
    default:
      return `Aumenta di ${stepValue} kg al completamento delle serie target.`;
  }
}

export function inferDefaultUnitForVariantForm(params: {
  equipment: ExerciseVariant['equipment'];
  category: ExerciseVariant['category'];
  name?: string;
}): ExerciseVariant['defaultUnit'] {
  const { equipment, category, name = '' } = params;
  const lower = name.toLowerCase();

  if (equipment === 'air_bike') return 'calorie';
  if (equipment === 'vogatore' || equipment === 'skierg' || equipment === 'tapis_roulant') {
    return lower.includes('cal') ? 'calorie' : 'metri';
  }
  if (category === 'cardio') {
    return lower.includes('metr') || lower.includes('m ') ? 'metri' : 'calorie';
  }
  if (containsToken(lower, ISOMETRIC_NAME_TOKENS)) {
    return 'secondi';
  }
  if (containsToken(lower, CARRY_NAME_TOKENS) && (lower.includes('40m') || lower.includes('metri'))) {
    return 'metri';
  }
  if (equipment === 'box_plyo' || equipment === 'corpo libero' || equipment === 'sbarra' || equipment === 'med_ball') {
    return 'ripetizioni';
  }
  if (equipment === 'manubri') {
    return 'kg_lato';
  }
  return 'kg';
}
