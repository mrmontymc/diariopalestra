import {
  EquipmentType,
  ExerciseCategory,
  ExerciseVariant,
  JointImpactLevel,
  LegacyMetconProtocolType,
  MetconCatalogAllowedFormat,
  MetconEligibilityRestriction,
  MetconEligibilityStatus,
  MetconEmomMode,
  MetconEnvironmentRequirement,
  MetconEquipmentRequirementGroup,
  MetconExerciseMetadata,
  MetconLoadMode,
  MetconMovementLaterality,
  MetconPrescriptionRange,
  MetconPrescriptionUnit,
  MetconProtocolType,
  MovementPattern,
  MuscleGroup,
  StressLoadLevel,
  TechnicalComplexityLevel
} from '../types/workout';
import type { MetconIntensityLevel } from '../types/metconEngine';
import type { IntervalComposerCandidate } from './metconIntervalComposer';
import { INITIAL_EXERCISE_VARIANTS } from '../data/defaultVariants';
import {
  isVariantMetconAutoEligible,
  normalizeRedundancyGroup,
  normalizeVariantMetconMetadata,
  requiresEvenRepCount,
  snapToNearestEvenInBounds,
  type NormalizedVariantMetconProfile
} from './metconCatalog';
import { hashSeedToUint32 } from './metconSeed';
import { EMOM_DEFAULT_INTERVAL_SEC } from './metconTiming';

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
  allowedFormats?: MetconCatalogAllowedFormat[];
  metadata: MetconExerciseMetadata;
  variant: ExerciseVariant;
  defaultWeightKg?: number;
  note?: string;
}

export interface MetconCandidateFilterOptions {
  bodyweightOnly?: boolean;
  format?: MetconProtocolType;
  allowConditional?: boolean;
  intensity?: MetconIntensityLevel | 'moderate' | 'high' | 'beast';
}

export interface AdaptedMetconPools {
  cardioCandidates: MetconCandidate[];
  functionalCandidates: MetconCandidate[];
  allEligibleCandidates: MetconCandidate[];
  excludedVariantsCount: number;
  catalogFingerprint: string;
}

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
 * Checks whether an exercise variant has no external load based strictly on C.2 `loadMode === 'none'`.
 * Never infers bodyweight eligibility from `variant.equipment === 'corpo libero'`.
 */
export function isCandidateBodyweight(variant: Partial<ExerciseVariant>): boolean {
  const normalized = normalizeVariantMetconMetadata(variant);
  return normalized.metadata?.loadMode === 'none';
}

export interface PrescriptionScalingContext {
  emomMode?: MetconEmomMode;
  emomIntervalSec?: number;
  movementsCount?: number;
  availableWindowSec?: number;
  intensity?: MetconIntensityLevel | null;
  laterality?: MetconMovementLaterality;
}

const EMOM_SCALING_MIN_WINDOW_SEC = 15;
const EMOM_SCALING_MAX_WINDOW_SEC = 120;

/**
 * Resolves the effective available time window (in seconds) per movement for EMOM scaling.
 * - `alternating_station`: full `emomIntervalSec`
 * - `all_movements`: `emomIntervalSec / movementsCount`
 * - When called without explicit EMOM context: values `< 3` min are treated as an explicit
 *   per-movement window in minutes; total WOD durations `>= 3` min default to the standard
 *   60s station interval rather than scaling a single interval across the full workout duration.
 */
export function computeEffectiveEmomMovementWindowSec(
  durationMin: number,
  context?: PrescriptionScalingContext
): number | null {
  if (typeof durationMin !== 'number' || !Number.isFinite(durationMin) || durationMin <= 0) {
    return null;
  }

  if (context?.availableWindowSec !== undefined) {
    if (
      typeof context.availableWindowSec !== 'number' ||
      !Number.isFinite(context.availableWindowSec) ||
      context.availableWindowSec <= 0
    ) {
      return null;
    }
    return context.availableWindowSec;
  }

  if (context?.emomIntervalSec !== undefined) {
    if (
      typeof context.emomIntervalSec !== 'number' ||
      !Number.isFinite(context.emomIntervalSec) ||
      context.emomIntervalSec <= 0
    ) {
      return null;
    }
    if (context.emomMode === 'all_movements') {
      const count = context.movementsCount;
      if (typeof count !== 'number' || !Number.isInteger(count) || count < 1) {
        return null;
      }
      return context.emomIntervalSec / count;
    }
    return context.emomIntervalSec;
  }

  if (durationMin < 3) {
    return durationMin * 60;
  }

  return EMOM_DEFAULT_INTERVAL_SEC;
}

/**
 * Scales a prescription range based on format, intensity, and EMOM station window.
 * - `amrap` (or omitted format): decoupled from protocol duration/time cap
 *   (`durationMin` only validates > 0 finite protocol horizon) and modulated strictly within
 *   `[range.min, range.max]` around a neutral baseline (`0.5`) via `intensity`.
 * - `for_time`: decoupled from both protocol duration/time cap and `intensity`
 *   (uses fixed neutral baseline `0.5`); `intensity` modulates only `targetRounds` (3/4/5).
 * - `emom`: scales strictly by the effective time available per movement/station (`15s..120s`)
 *   and enforces temporal consistency for `secondi` prescriptions (`value <= availableSec`).
 * Guarantees result is strictly bounded between range.min and range.max,
 * rejecting non-finite, negative, zero, or temporally impossible inputs.
 */
export function scalePrescriptionForDuration(
  range: MetconPrescriptionRange,
  durationMin: number,
  format?: LegacyMetconProtocolType,
  scalingContext?: PrescriptionScalingContext
): number | null {
  if (
    !range ||
    typeof range.min !== 'number' ||
    typeof range.max !== 'number' ||
    !Number.isFinite(range.min) ||
    !Number.isFinite(range.max) ||
    range.min <= 0 ||
    range.max <= 0 ||
    range.min > range.max
  ) {
    return null;
  }

  if (
    typeof durationMin !== 'number' ||
    !Number.isFinite(durationMin) ||
    durationMin <= 0
  ) {
    return null;
  }

  const intensityOffset =
    scalingContext?.intensity === 'controlled'
      ? -0.20
      : scalingContext?.intensity === 'peak'
        ? 0.20
        : 0;
  const enforceEvenReps =
    range.unit === 'ripetizioni' &&
    requiresEvenRepCount(scalingContext?.laterality, 'ripetizioni');

  if (format === 'emom') {
    const availableSec = computeEffectiveEmomMovementWindowSec(durationMin, scalingContext);
    if (availableSec === null || !Number.isFinite(availableSec) || availableSec <= 0) {
      return null;
    }

    const ratio = Math.max(
      0,
      Math.min(
        1,
        (availableSec - EMOM_SCALING_MIN_WINDOW_SEC) /
          (EMOM_SCALING_MAX_WINDOW_SEC - EMOM_SCALING_MIN_WINDOW_SEC)
      )
    );
    const effectiveRatio = Math.max(0, Math.min(1, ratio + intensityOffset));

    if (range.unit === 'secondi') {
      if (range.min > availableSec) {
        return null;
      }
      const maxAllowedSec = Math.min(range.max, Math.floor(availableSec));
      if (!Number.isFinite(maxAllowedSec) || maxAllowedSec < range.min) {
        return null;
      }
      if (range.min === maxAllowedSec) {
        return Math.round(range.min);
      }
      const rawSec = range.min + (maxAllowedSec - range.min) * effectiveRatio;
      const scaledSec = Math.round(rawSec);
      const clampedSec = Math.max(range.min, Math.min(maxAllowedSec, scaledSec));
      return Number.isFinite(clampedSec) && clampedSec > 0 ? clampedSec : null;
    }

    if (range.min === range.max) {
      const rounded = Math.round(range.min);
      return enforceEvenReps
        ? snapToNearestEvenInBounds(rounded, range.min, range.max)
        : rounded;
    }

    if (availableSec <= EMOM_SCALING_MIN_WINDOW_SEC || ratio === 0) {
      return enforceEvenReps
        ? snapToNearestEvenInBounds(range.min, range.min, range.max)
        : range.min;
    }

    const raw = range.min + (range.max - range.min) * effectiveRatio;
    let scaled = Math.round(raw);
    if (range.unit === 'metri' && range.max - range.min >= 100) {
      scaled = Math.round(raw / 25) * 25;
    }

    const clamped = Math.max(range.min, Math.min(range.max, scaled));
    if (!Number.isFinite(clamped) || clamped <= 0) {
      return null;
    }
    return enforceEvenReps
      ? snapToNearestEvenInBounds(clamped, range.min, range.max)
      : clamped;
  }

  if (range.min === range.max) {
    const rounded = Math.round(range.min);
    return enforceEvenReps
      ? snapToNearestEvenInBounds(rounded, range.min, range.max)
      : rounded;
  }

  const baseRatio = 0.5;
  const effectiveRatio =
    format === 'for_time'
      ? baseRatio
      : Math.max(0, Math.min(1, baseRatio + intensityOffset));
  const raw = range.min + (range.max - range.min) * effectiveRatio;

  let scaled = Math.round(raw);
  if (range.unit === 'metri' && range.max - range.min >= 100) {
    scaled = Math.round(raw / 25) * 25;
  }

  const clamped = Math.max(range.min, Math.min(range.max, scaled));
  if (!Number.isFinite(clamped) || clamped <= 0) {
    return null;
  }
  return enforceEvenReps
    ? snapToNearestEvenInBounds(clamped, range.min, range.max)
    : clamped;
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

interface CanonicalCatalogFingerprintEntry {
  id: string;
  cat: ExerciseCategory;
  eq: EquipmentType;
  bw: boolean;
  cardio: boolean;
  pp: MovementPattern;
  sp: MovementPattern[];
  pm: MuscleGroup;
  sm: MuscleGroup[];
  el: MetconEligibilityStatus;
  ji: JointImpactLevel;
  ll: StressLoadLevel;
  al: StressLoadLevel;
  tc: TechnicalComplexityLevel;
  lm: MetconLoadMode | null;
  eqr: MetconEquipmentRequirementGroup[] | null;
  enr: MetconEnvironmentRequirement[] | null;
  rg: string | null;
  er: MetconEligibilityRestriction[] | null;
  af: MetconCatalogAllowedFormat[] | null;
  lat: MetconMovementLaterality | null;
  rx: Array<{ u: MetconPrescriptionUnit; min: number; max: number }> | null;
}

function compareAsciiStrings(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

function compareMetconCandidates(a: MetconCandidate, b: MetconCandidate): number {
  const byId = compareAsciiStrings(a.variantId, b.variantId);
  if (byId !== 0) return byId;
  return compareAsciiStrings(a.name, b.name);
}

function buildCanonicalFingerprintEntry(params: {
  variantId: string;
  category: ExerciseCategory;
  equipment: EquipmentType;
  isBodyweight: boolean;
  isCardio: boolean;
  primaryPattern: MovementPattern;
  secondaryPatterns: readonly MovementPattern[];
  primaryMuscleGroup: MuscleGroup;
  secondaryMuscles: readonly MuscleGroup[];
  metadata: MetconExerciseMetadata;
  prescriptions?: readonly MetconPrescriptionRange[];
}): CanonicalCatalogFingerprintEntry {
  const { metadata } = params;
  const canonicalEqReq =
    metadata.equipmentRequirements !== undefined
      ? metadata.equipmentRequirements
          .map(group => [...group].sort(compareAsciiStrings))
          .sort((a, b) => compareAsciiStrings(a.join(','), b.join(',')))
      : null;
  const canonicalEnvReq =
    metadata.environmentRequirements !== undefined
      ? [...metadata.environmentRequirements].sort(compareAsciiStrings)
      : null;
  const canonicalRestrictions =
    metadata.eligibilityRestrictions !== undefined
      ? [...metadata.eligibilityRestrictions].sort(compareAsciiStrings)
      : null;
  const canonicalAllowedFormats =
    metadata.allowedFormats !== undefined
      ? [...metadata.allowedFormats].sort(compareAsciiStrings)
      : null;
  const rawPrescriptions = params.prescriptions ?? metadata.prescriptions;
  const canonicalPrescriptions =
    rawPrescriptions !== undefined
      ? [...rawPrescriptions]
          .map(p => ({ u: p.unit, min: p.min, max: p.max }))
          .sort(
            (a, b) =>
              compareAsciiStrings(a.u, b.u) || a.min - b.min || a.max - b.max
          )
      : null;

  return {
    id: params.variantId,
    cat: params.category,
    eq: params.equipment,
    bw: params.isBodyweight,
    cardio: params.isCardio,
    pp: params.primaryPattern,
    sp: [...params.secondaryPatterns].sort(compareAsciiStrings),
    pm: params.primaryMuscleGroup,
    sm: [...params.secondaryMuscles].sort(compareAsciiStrings),
    el: metadata.eligibility,
    ji: metadata.jointImpact,
    ll: metadata.lumbarLoad,
    al: metadata.axialLoad,
    tc: metadata.technicalComplexity,
    lm: metadata.loadMode ?? null,
    eqr: canonicalEqReq,
    enr: canonicalEnvReq,
    rg: normalizeRedundancyGroup(metadata.redundancyGroup),
    er: canonicalRestrictions,
    af: canonicalAllowedFormats,
    lat: metadata.laterality ?? null,
    rx: canonicalPrescriptions
  };
}

function compareCanonicalFingerprintEntries(
  a: CanonicalCatalogFingerprintEntry,
  b: CanonicalCatalogFingerprintEntry
): number {
  const byId = compareAsciiStrings(a.id, b.id);
  if (byId !== 0) return byId;
  return compareAsciiStrings(JSON.stringify(a), JSON.stringify(b));
}

function projectVariantForCatalogFingerprint(
  variant: ExerciseVariant,
  normalized: NormalizedVariantMetconProfile
): CanonicalCatalogFingerprintEntry | null {
  if (
    !normalized.variantId ||
    !normalized.isComplete ||
    !normalized.metadata ||
    !normalized.primaryPattern ||
    normalized.errors.length > 0
  ) {
    return null;
  }

  const isBodyweight = normalized.metadata.loadMode === 'none';
  const isCardio =
    variant.category === 'cardio' || normalized.primaryPattern === 'cyclic_cardio';

  return buildCanonicalFingerprintEntry({
    variantId: normalized.variantId,
    category: variant.category,
    equipment: variant.equipment,
    isBodyweight,
    isCardio,
    primaryPattern: normalized.primaryPattern,
    secondaryPatterns: normalized.secondaryPatterns,
    primaryMuscleGroup: normalized.primaryMuscleGroup || variant.muscleGroup,
    secondaryMuscles: normalized.secondaryMuscles,
    metadata: normalized.metadata
  });
}

/**
 * Computes a compact, deterministic, order-independent FNV-1a 32-bit diagnostic
 * fingerprint over the canonical representation of all active, structurally valid
 * catalog variants (regardless of eligibility: `eligible`, `conditional`, or `not_eligible`).
 * Excludes archived variants, structurally invalid/incomplete variants,
 * presentation/descriptive fields (name, notes, eligibilityNotes, UI flags),
 * and runtime generation context (inventory, Context Analyzer, seed, format, fallback).
 */
export function computeMetconReferenceCatalogFingerprint(
  variants?: readonly ExerciseVariant[]
): string {
  const sourceVariants = variants ?? INITIAL_EXERCISE_VARIANTS;
  const entries: CanonicalCatalogFingerprintEntry[] = [];

  for (const variant of sourceVariants) {
    if (!variant || variant.isArchived === true) {
      continue;
    }
    const normalized = normalizeVariantMetconMetadata(variant);
    const entry = projectVariantForCatalogFingerprint(variant, normalized);
    if (entry) {
      entries.push(entry);
    }
  }

  entries.sort(compareCanonicalFingerprintEntries);
  const hash = hashSeedToUint32(
    JSON.stringify({
      fingerprintFormatVersion: 2,
      entries
    })
  );
  return `fnv1a_${hash.toString(16).padStart(8, '0')}`;
}

/**
 * Computes a compact, deterministic, order-independent FNV-1a 32-bit diagnostic
 * fingerprint over the canonical representation of an adapted MetconCandidate subset.
 * Excludes presentation/descriptive fields (notes, eligibilityNotes, UI flags).
 */
export function computeMetconCatalogFingerprint(
  candidates: readonly MetconCandidate[]
): string {
  const canonicalPayload = [...candidates]
    .sort(compareMetconCandidates)
    .map(c =>
      buildCanonicalFingerprintEntry({
        variantId: c.variantId,
        category: c.category,
        equipment: c.equipment,
        isBodyweight: c.isBodyweight,
        isCardio: c.isCardio,
        primaryPattern: c.primaryPattern,
        secondaryPatterns: c.secondaryPatterns,
        primaryMuscleGroup: c.primaryMuscleGroup,
        secondaryMuscles: c.secondaryMuscles,
        metadata: c.metadata,
        prescriptions: c.prescriptions
      })
    );

  const hash = hashSeedToUint32(JSON.stringify(canonicalPayload));
  return `fnv1a_${hash.toString(16).padStart(8, '0')}`;
}

export type AdaptedMetconCandidatePools = Omit<AdaptedMetconPools, 'catalogFingerprint'>;

/**
 * Pure and deterministic adapter converting an ExerciseVariant catalog into
 * canonically sorted pools of eligible Metcon candidates without recomputing
 * the reference catalog fingerprint.
 */
export function adaptMetconCandidatePools(
  variants?: readonly ExerciseVariant[],
  options?: MetconCandidateFilterOptions
): AdaptedMetconCandidatePools {
  const sourceVariants = variants ?? INITIAL_EXERCISE_VARIANTS;

  const cardioCandidates: MetconCandidate[] = [];
  const functionalCandidates: MetconCandidate[] = [];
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

    const isBw = normalized.metadata.loadMode === 'none';
    if (options?.bodyweightOnly && !isBw) {
      continue;
    }

    const rawPrescriptions = normalized.metadata.prescriptions || [];
    const validPrescriptions = rawPrescriptions.filter(
      p =>
        p &&
        typeof p.min === 'number' &&
        typeof p.max === 'number' &&
        Number.isFinite(p.min) &&
        Number.isFinite(p.max) &&
        p.min > 0 &&
        p.max >= p.min &&
        ['ripetizioni', 'calorie', 'metri', 'secondi'].includes(p.unit)
    );

    if (validPrescriptions.length === 0) {
      continue;
    }

    const isCardio =
      variant.category === 'cardio' || normalized.primaryPattern === 'cyclic_cardio';

    const defaultWeightKg = undefined;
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
      prescriptions: validPrescriptions,
      isBodyweight: isBw,
      isCardio,
      allowedFormats: normalized.metadata.allowedFormats,
      metadata: normalized.metadata,
      variant,
      defaultWeightKg,
      note
    };

    allEligibleCandidates.push(candidate);
  }

  // Canonicalize all eligible candidates in locale-independent ASCII variantId order
  // so every derived pool is completely independent of input variants ordering.
  allEligibleCandidates.sort(compareMetconCandidates);

  for (const candidate of allEligibleCandidates) {
    if (candidate.isCardio) {
      cardioCandidates.push(candidate);
    } else {
      functionalCandidates.push(candidate);
    }
  }

  const excludedVariantsCount = sourceVariants.length - allEligibleCandidates.length;

  return {
    cardioCandidates,
    functionalCandidates,
    allEligibleCandidates,
    excludedVariantsCount
  };
}

/**
 * Pure and deterministic adapter converting an ExerciseVariant catalog into
 * canonically sorted pools of eligible Metcon candidates together with the
 * canonical reference catalog fingerprint.
 */
export function adaptMetconCandidates(
  variants?: readonly ExerciseVariant[],
  options?: MetconCandidateFilterOptions
): AdaptedMetconPools {
  const sourceVariants = variants ?? INITIAL_EXERCISE_VARIANTS;
  const pools = adaptMetconCandidatePools(sourceVariants, options);
  const catalogFingerprint = computeMetconReferenceCatalogFingerprint(sourceVariants);

  return {
    ...pools,
    catalogFingerprint
  };
}

function cloneMetconExerciseMetadata(
  metadata: MetconExerciseMetadata
): MetconExerciseMetadata {
  return {
    ...metadata,
    ...(metadata.eligibilityRestrictions !== undefined
      ? { eligibilityRestrictions: [...metadata.eligibilityRestrictions] }
      : {}),
    ...(metadata.allowedFormats !== undefined
      ? { allowedFormats: [...metadata.allowedFormats] }
      : {}),
    ...(metadata.prescriptions !== undefined
      ? { prescriptions: metadata.prescriptions.map(p => ({ ...p })) }
      : {}),
    ...(metadata.equipmentRequirements !== undefined
      ? { equipmentRequirements: metadata.equipmentRequirements.map(group => [...group]) }
      : {}),
    ...(metadata.environmentRequirements !== undefined
      ? { environmentRequirements: [...metadata.environmentRequirements] }
      : {})
  };
}

function cloneExerciseVariantForAdapter(variant: ExerciseVariant): ExerciseVariant {
  return {
    ...variant,
    ...(variant.secondaryPatterns !== undefined
      ? { secondaryPatterns: [...variant.secondaryPatterns] }
      : {}),
    ...(variant.secondaryMuscles !== undefined
      ? { secondaryMuscles: [...variant.secondaryMuscles] }
      : {}),
    ...(variant.metconMetadata !== undefined
      ? { metconMetadata: cloneMetconExerciseMetadata(variant.metconMetadata) }
      : {})
  };
}

/**
 * Pure, deterministic adapter converting a pipeline `MetconCandidate` into the
 * `IntervalComposerCandidate` contract consumed by `metconIntervalComposer.ts`.
 *
 * Guarantees:
 * - Zero mutations of source candidate, metadata, variant, or nested arrays/objects.
 * - Preserves `allowedFormats`, `eligibility`, and `eligibilityRestrictions` strictly
 *   without inventing values, prescriptions, or legacy-to-interval format conversions.
 * - Never invokes `composeIntervalSequence()`.
 */
export function toIntervalComposerCandidate(
  candidate: MetconCandidate
): IntervalComposerCandidate {
  const sourceAllowedFormats =
    candidate.allowedFormats !== undefined
      ? candidate.allowedFormats
      : candidate.metadata?.allowedFormats;
  const sourceRestrictions = candidate.metadata?.eligibilityRestrictions;

  return {
    variantId: candidate.variantId,
    name: candidate.name,
    primaryPattern: candidate.primaryPattern,
    prescriptions: Array.isArray(candidate.prescriptions)
      ? candidate.prescriptions.map(p => ({ ...p }))
      : [],
    isCardio: candidate.isCardio,
    ...(candidate.metadata?.laterality !== undefined
      ? { laterality: candidate.metadata.laterality }
      : {}),
    ...(Array.isArray(sourceAllowedFormats)
      ? { allowedFormats: [...sourceAllowedFormats] }
      : {}),
    ...(candidate.metadata?.eligibility !== undefined
      ? { eligibility: candidate.metadata.eligibility }
      : {}),
    ...(Array.isArray(sourceRestrictions)
      ? { eligibilityRestrictions: [...sourceRestrictions] }
      : {}),
    ...(candidate.note !== undefined ? { note: candidate.note } : {}),
    ...(candidate.variant !== undefined
      ? { variant: cloneExerciseVariantForAdapter(candidate.variant) }
      : {})
  };
}

