import {
  EquipmentType,
  ExerciseCategory,
  ExerciseVariant,
  MetconConfig,
  MetconExerciseMetadata,
  MetconPrescriptionRange,
  MetconPrescriptionUnit,
  MovementPattern,
  MuscleGroup
} from '../types/workout';
import { INITIAL_EXERCISE_VARIANTS } from '../data/defaultVariants';
import {
  isVariantMetconAutoEligible,
  normalizeVariantMetconMetadata
} from './metconCatalog';

export interface MetconCandidate {
  variantId: string;
  name: string;
  category: ExerciseCategory;
  equipment: EquipmentType;
  primaryPattern: MovementPattern;
  secondaryPatterns: MovementPattern[];
  primaryMuscleGroup: MuscleGroup;
  secondaryMuscles: MuscleGroup[];
  prescriptions: MetconPrescriptionRange[];
  isBodyweight: boolean;
  isCardio: boolean;
  allowedFormats?: MetconConfig['type'][];
  metadata: MetconExerciseMetadata;
  variant: ExerciseVariant;
  defaultWeightKg?: number;
  note?: string;
}

export interface MetconCandidateFilterOptions {
  bodyweightOnly?: boolean;
  format?: MetconConfig['type'];
  allowConditional?: boolean;
  intensity?: 'moderate' | 'high' | 'beast';
}

export interface AdaptedMetconPools {
  cardioCandidates: MetconCandidate[];
  functionalCandidates: MetconCandidate[];
  powerOverheadCandidates: MetconCandidate[];
  hipsLegsCandidates: MetconCandidate[];
  gymnasticsCoreCandidates: MetconCandidate[];
  allEligibleCandidates: MetconCandidate[];
  excludedVariantsCount: number;
}

const POWER_OVERHEAD_PATTERNS = new Set<MovementPattern>([
  'push_horizontal',
  'push_vertical',
  'pull_horizontal',
  'pull_vertical',
  'ballistic_power',
  'olympic_lift'
]);

const HIPS_LEGS_PATTERNS = new Set<MovementPattern>([
  'squat',
  'hinge',
  'lunge'
]);

const GYMNASTICS_CORE_PATTERNS = new Set<MovementPattern>([
  'core_stability',
  'core_dynamic',
  'locomotion',
  'gymnastics',
  'carry'
]);

/**
 * Standard suggested default working weights for common METCON movements (in kg).
 * Movements not listed or bodyweight movements default to undefined weight.
 */
export const DEFAULT_METCON_WEIGHTS: Readonly<Record<string, number>> = Object.freeze({
  thruster_bilanciere: 35,
  thruster_manubri: 16,
  thruster_kettlebell: 16,
  db_snatch_alt: 18,
  hang_power_clean_db: 18,
  push_press_db: 16,
  push_press_manubri: 16,
  kettlebell_clean_jerk: 20,
  power_clean_bilanciere: 40,
  kb_swing_usa: 24,
  kb_swing: 20,
  stacco_kettlebell: 24,
  wall_ball: 9,
  walking_lunges_db: 14,
  affondi_indietro_manubri: 14,
  camminata_affondi: 14,
  goblet_squat_metcon: 20,
  goblet_squat_pesante: 24,
  front_squat_kb: 20,
  slam_ball: 12,
  sandbag_clean: 30,
  dball_carry: 30,
  renegade_row: 16,
  renegade_row_db: 16,
  devil_press: 14,
  man_makers_db: 12,
  dumbbell_squat_clean: 16,
  farmer_walk: 24,
  farmer_walk_suitcase: 24,
  farmer_walk_rack: 20
});

/**
 * Standard execution and coaching cues for canonical METCON movements.
 */
export const DEFAULT_METCON_NOTES: Readonly<Record<string, string>> = Object.freeze({
  air_bike: 'Ritmo costante, spinta sincrona braccia e gambe',
  vogatore_metcon: 'Passo split controllato, forte spinta con i talloni',
  skierg: 'Flessione del busto con addome contratto, trazione energica',
  curved_treadmill: 'Corsa sul terzo anteriore della pedana, cadenza elevata',
  shuttle_run_metcon: 'Sprint 10m andata e ritorno con tocco mano a terra',
  tapis_salita_camminata: 'Camminata a pendenza sostenuta senza impatti su caviglie e ginocchia',
  jump_rope_du: 'Salti doppi o singoli a ritmo sostenuto con polsi rilassati',
  corsa_libera: 'Passo costante e respirazione controllata',
  tapis_roulant: 'Corsa a ritmo costante',
  air_runner: 'Corsa dinamica a passo svelto',
  thruster_bilanciere: 'Accosciata profonda e spinta fluida sopra la testa',
  thruster_manubri: 'Manubri alle spalle, squat e lock-out continuo',
  db_snatch_alt: 'Slancio esplosivo da terra alternando le braccia',
  hang_power_clean_db: 'Dalle ginocchia alle spalle con potente estensione delle anche',
  push_press_db: 'Dip rapido con le gambe e spinta esplosiva overhead',
  push_press_manubri: 'Dip rapido con le gambe e spinta esplosiva overhead',
  kettlebell_clean_jerk: 'Girata al petto e spinta ad incastro',
  power_clean_bilanciere: 'Partenza da terra o sospensione, ricezione a 1/4 di squat',
  push_up_piedi_rialzati: 'Petto al pavimento, corpo rigido in asse e spinta esplosiva',
  push_up: 'Petto al pavimento, corpo rigido in asse e spinta esplosiva',
  hand_release_pushup: 'Rilascio completo dei palmi a terra, risalita rigida in plank',
  trazioni_sbarra: 'Tirata verticale controllata fino al mento sopra la sbarra',
  kb_swing_usa: "Cerniera d'anca esplosiva, dorsali ingaggiati",
  kb_swing: "Cerniera d'anca esplosiva, spinta dinamica dal bacino",
  wall_ball: 'Squat sotto il parallelo e lancio pulito a 3 metri',
  box_jump: 'Atterraggio morbido, estensione completa delle anche in cima',
  burpee_box_jump: 'Petto a terra, risalita e salto oltre il box',
  walking_lunges_db: 'Ginocchio sfiora il pavimento a 90°, tronco eretto',
  goblet_squat_metcon: 'Gomiti dentro le ginocchia, discesa e risalita dinamica',
  slam_ball: 'Estensione totale e schiacciata a terra a tutta forza',
  sandbag_clean: 'Sollevamento da terra a spalla alternata',
  burpees_over_bar: "Petto e cosce a terra, salto a due piedi oltre l'attrezzo",
  burpees_classici: 'Petto a terra, risalita dinamica e salto con tocco mani sopra la testa',
  toes_to_bar: 'Kipping fluido, punte dei piedi a contatto con la sbarra',
  renegade_row_db: 'Plank stabile sui manubri con trazione alternata',
  devil_press: 'Burpee sui manubri + snatch esplosivo overhead continuo',
  man_makers_db: 'Push-up + row dx + row sx + squat clean thruster',
  air_squat: 'Accosciata completa sotto il parallelo e spinta dinamica dai talloni',
  affondi_corpo_libero: 'Passo lungo, ginocchio posteriore sfiora terra, tronco verticale',
  v_up: 'Chiusura simultanea addome-gambe mantenendo la zona lombare aderente',
  sit_up: 'Schiena a terra, risalita completa fino a toccare le punte dei piedi'
});

/**
 * Checks whether an exercise variant is pure bodyweight based strictly on equipment.
 * In M.1, only `equipment === 'corpo libero'` is considered pure bodyweight.
 * Exercises requiring bars, boxes, or external loads are excluded.
 */
export function isCandidateBodyweight(variant: Partial<ExerciseVariant>): boolean {
  return variant.equipment === 'corpo libero';
}

/**
 * Scales a prescription range based on target duration (in minutes).
 * Typically calibrated for Metcons between 9 and 15 minutes.
 * Guarantees result is clamped between range.min and range.max.
 */
export function scalePrescriptionForDuration(
  range: MetconPrescriptionRange,
  durationMin: number,
  _format?: MetconConfig['type']
): number {
  if (range.min >= range.max) {
    return range.min;
  }
  const clampedDuration = Math.max(9, Math.min(15, durationMin));
  const ratio = (clampedDuration - 9) / 6;
  const raw = range.min + (range.max - range.min) * ratio;

  if (range.unit === 'metri' && range.max - range.min >= 100) {
    const roundedMeters = Math.round(raw / 25) * 25;
    return Math.max(range.min, Math.min(range.max, roundedMeters));
  }

  const rounded = Math.round(raw);
  return Math.max(range.min, Math.min(range.max, rounded));
}

/**
 * Formats a prescription value and unit into a readable display label.
 */
export function formatPrescriptionLabel(
  unit: MetconPrescriptionUnit,
  value: number,
  weightKg?: number
): string {
  let label = '';
  switch (unit) {
    case 'ripetizioni':
      label = `${value} rip`;
      break;
    case 'calorie':
      label = `${value} calorie`;
      break;
    case 'metri':
      label = `${value} metri`;
      break;
    case 'secondi':
      label = `${value} sec`;
      break;
  }
  if (weightKg !== undefined && weightKg > 0) {
    label += ` (${weightKg} kg)`;
  }
  return label;
}

/**
 * Pure and deterministic adapter converting an ExerciseVariant catalog into
 * categorized pools of eligible Metcon candidates.
 */
export function adaptMetconCandidates(
  variants?: readonly ExerciseVariant[],
  options?: MetconCandidateFilterOptions
): AdaptedMetconPools {
  const sourceVariants = variants ?? INITIAL_EXERCISE_VARIANTS;

  const cardioCandidates: MetconCandidate[] = [];
  const functionalCandidates: MetconCandidate[] = [];
  const powerOverheadCandidates: MetconCandidate[] = [];
  const hipsLegsCandidates: MetconCandidate[] = [];
  const gymnasticsCoreCandidates: MetconCandidate[] = [];
  const allEligibleCandidates: MetconCandidate[] = [];

  for (const variant of sourceVariants) {
    if (variant.isArchived === true) {
      continue;
    }

    const normalized = normalizeVariantMetconMetadata(variant);
    if (!normalized.isComplete || !normalized.metadata || normalized.errors.length > 0) {
      continue;
    }

    const isAutoEligible = isVariantMetconAutoEligible(variant, {
      format: options?.format,
      allowConditional: options?.allowConditional
    });
    if (!isAutoEligible) {
      continue;
    }

    const isBw = isCandidateBodyweight(variant);
    if (options?.bodyweightOnly && !isBw) {
      continue;
    }

    const prescriptions = normalized.metadata.prescriptions || [];
    const isCardio =
      variant.category === 'cardio' || normalized.primaryPattern === 'cyclic_cardio';

    const defaultWeightKg = isBw ? undefined : DEFAULT_METCON_WEIGHTS[variant.id];
    const note =
      variant.notes ||
      DEFAULT_METCON_NOTES[variant.id] ||
      normalized.metadata.eligibilityNotes;

    const candidate: MetconCandidate = {
      variantId: variant.id,
      name: variant.name,
      category: variant.category,
      equipment: variant.equipment,
      primaryPattern: normalized.primaryPattern!,
      secondaryPatterns: normalized.secondaryPatterns,
      primaryMuscleGroup: normalized.primaryMuscleGroup || variant.muscleGroup,
      secondaryMuscles: normalized.secondaryMuscles,
      prescriptions,
      isBodyweight: isBw,
      isCardio,
      allowedFormats: normalized.metadata.allowedFormats,
      metadata: normalized.metadata,
      variant,
      defaultWeightKg,
      note
    };

    allEligibleCandidates.push(candidate);

    if (isCardio) {
      cardioCandidates.push(candidate);
    } else {
      functionalCandidates.push(candidate);

      const primary = candidate.primaryPattern;
      if (POWER_OVERHEAD_PATTERNS.has(primary)) {
        powerOverheadCandidates.push(candidate);
      } else if (HIPS_LEGS_PATTERNS.has(primary)) {
        hipsLegsCandidates.push(candidate);
      } else if (GYMNASTICS_CORE_PATTERNS.has(primary)) {
        gymnasticsCoreCandidates.push(candidate);
      } else {
        powerOverheadCandidates.push(candidate);
      }
    }
  }

  const excludedVariantsCount = sourceVariants.length - allEligibleCandidates.length;

  return {
    cardioCandidates,
    functionalCandidates,
    powerOverheadCandidates,
    hipsLegsCandidates,
    gymnasticsCoreCandidates,
    allEligibleCandidates,
    excludedVariantsCount
  };
}
