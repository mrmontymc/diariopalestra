import type {
  ExerciseCategory,
  EquipmentType,
  MovementPattern,
  MuscleGroup,
  JointImpactLevel,
  StressLoadLevel,
  TechnicalComplexityLevel,
  MetconEligibilityStatus,
  MetconEligibilityRestriction,
  MetconPrescriptionRange,
  MetconPrescriptionUnit,
  LegacyMetconProtocolType,
  ExerciseVariant,
  MetconMovementSemanticSnapshot,
  ResolvedMetconMovementSemanticSnapshot,
  UnresolvedMetconMovementSemanticSnapshot,
  MetconSnapshotClassificationStatus,
  MetconSnapshotCategory,
  MetconMovementSemanticClassification
} from '../types/workout';

export type {
  MetconSnapshotClassificationStatus,
  MetconSnapshotCategory,
  MetconMovementSemanticClassification
};
import {
  normalizeVariantMetconMetadata,
  JOINT_IMPACT_LEVELS,
  METCON_ELIGIBILITY_RESTRICTIONS,
  METCON_ELIGIBILITY_STATUSES,
  METCON_FORMAT_TYPES,
  METCON_PRESCRIPTION_UNITS,
  MOVEMENT_PATTERNS,
  MUSCLE_GROUP_VALUES,
  STRESS_LOAD_LEVELS,
  TECHNICAL_COMPLEXITY_LEVELS
} from './metconCatalog';
import { getVariantMuscleInvolvement } from './muscleGroups';
import { isCandidateBodyweight } from './metconCandidateAdapter';

export const VALID_CATEGORIES = new Set<ExerciseCategory>([
  'fondamentale',
  'metabolico',
  'braccia',
  'cardio',
  'accessorio',
  'funzionale',
  'core'
]);

export const VALID_EQUIPMENTS = new Set<EquipmentType>([
  'bilanciere',
  'manubri',
  'kettlebell',
  'sbarra',
  'corpo libero',
  'vogatore',
  'air_bike',
  'skierg',
  'tapis_roulant',
  'cavi',
  'panca',
  'med_ball',
  'box_plyo'
]);

export const VALID_PATTERNS = new Set<MovementPattern>(MOVEMENT_PATTERNS);
export const VALID_MUSCLE_GROUPS = new Set<MuscleGroup>(MUSCLE_GROUP_VALUES);
export const VALID_JOINT_IMPACT = new Set<JointImpactLevel>(JOINT_IMPACT_LEVELS);
export const VALID_STRESS_LOAD = new Set<StressLoadLevel>(STRESS_LOAD_LEVELS);
export const VALID_TECHNICAL_COMPLEXITY = new Set<TechnicalComplexityLevel>(TECHNICAL_COMPLEXITY_LEVELS);
export const VALID_ELIGIBILITY = new Set<MetconEligibilityStatus>(METCON_ELIGIBILITY_STATUSES);
export const VALID_ELIGIBILITY_RESTRICTIONS = new Set<MetconEligibilityRestriction>(METCON_ELIGIBILITY_RESTRICTIONS);
export const VALID_ALLOWED_FORMATS = new Set<LegacyMetconProtocolType>(METCON_FORMAT_TYPES);
export const VALID_PRESCRIPTION_UNITS = new Set<MetconPrescriptionUnit>(METCON_PRESCRIPTION_UNITS);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function failValidation(path: string, reason: string): string {
  return `Dati non validi in "${path}": ${reason}.`;
}

export function buildUnresolvedMetconMovementSnapshot(params?: {
  originalVariantId?: string;
  originalName?: string;
}): UnresolvedMetconMovementSemanticSnapshot {
  return {
    formulaVersion: 1,
    variantResolved: false,
    ...(params?.originalVariantId && params.originalVariantId.trim().length > 0
      ? { originalVariantId: params.originalVariantId.trim() }
      : {}),
    ...(params?.originalName && params.originalName.trim().length > 0
      ? { originalName: params.originalName.trim() }
      : {})
  };
}

export function buildMetconMovementSemanticSnapshot(params: {
  variantId?: string;
  name: string;
  variants: readonly ExerciseVariant[];
}): MetconMovementSemanticSnapshot {
  const { variantId, name, variants } = params;
  const cleanId = typeof variantId === 'string' && variantId.trim().length > 0 ? variantId.trim() : null;
  const cleanName = typeof name === 'string' && name.trim().length > 0 ? name.trim() : '';
  const normalizedName = cleanName.toLowerCase();

  let matchedVariant: ExerciseVariant | null = null;

  if (cleanId) {
    // 1. If explicit variantId is provided, search exclusively for that ID
    const found = variants.find(v => v.id === cleanId);
    if (!found) {
      // 2 & 3. If ID does not exist in catalog, DO NOT fallback to name. Return unresolved snapshot
      return buildUnresolvedMetconMovementSnapshot({
        originalVariantId: cleanId,
        originalName: cleanName || undefined
      });
    }
    matchedVariant = found;
  } else if (normalizedName) {
    // 4 & 5. If ID is not provided, controlled nominal fallback
    const matches = variants.filter(v => v.name.trim().toLowerCase() === normalizedName);
    if (matches.length === 1) {
      matchedVariant = matches[0];
    } else {
      // 0 matches or ambiguous multiple matches
      return buildUnresolvedMetconMovementSnapshot({
        originalName: cleanName || undefined
      });
    }
  } else {
    return buildUnresolvedMetconMovementSnapshot();
  }

  const normalized = normalizeVariantMetconMetadata(matchedVariant);
  const muscleInvolvement = getVariantMuscleInvolvement(matchedVariant);
  const isBw = isCandidateBodyweight(matchedVariant);
  const isCardio = matchedVariant.category === 'cardio' || normalized.primaryPattern === 'cyclic_cardio';

  const snapshot: ResolvedMetconMovementSemanticSnapshot = {
    formulaVersion: 1,
    variantResolved: true,
    resolvedVariantId: matchedVariant.id,
    originalName: cleanName || matchedVariant.name,
    category: matchedVariant.category,
    equipment: matchedVariant.equipment,
    primaryPattern: normalized.primaryPattern || undefined,
    secondaryPatterns:
      normalized.secondaryPatterns && normalized.secondaryPatterns.length > 0
        ? [...normalized.secondaryPatterns]
        : undefined,
    primaryMuscleGroup: muscleInvolvement.primary || matchedVariant.muscleGroup,
    secondaryMuscles:
      muscleInvolvement.secondary && muscleInvolvement.secondary.length > 0
        ? [...muscleInvolvement.secondary]
        : undefined,
    jointImpact: normalized.metadata?.jointImpact,
    lumbarLoad: normalized.metadata?.lumbarLoad,
    axialLoad: normalized.metadata?.axialLoad,
    technicalComplexity: normalized.metadata?.technicalComplexity,
    eligibility: normalized.metadata?.eligibility,
    eligibilityRestrictions:
      normalized.metadata?.eligibilityRestrictions && normalized.metadata.eligibilityRestrictions.length > 0
        ? [...normalized.metadata.eligibilityRestrictions]
        : undefined,
    allowedFormats: (() => {
      const legacyFormats = normalized.metadata?.allowedFormats?.filter(
        (fmt): fmt is LegacyMetconProtocolType =>
          VALID_ALLOWED_FORMATS.has(fmt as LegacyMetconProtocolType)
      );
      return legacyFormats && legacyFormats.length > 0
        ? [...legacyFormats]
        : undefined;
    })(),
    eligibilityNotes: normalized.metadata?.eligibilityNotes ? normalized.metadata.eligibilityNotes : undefined,
    prescriptions:
      normalized.metadata?.prescriptions && normalized.metadata.prescriptions.length > 0
        ? normalized.metadata.prescriptions.map(p => ({ unit: p.unit, min: p.min, max: p.max }))
        : undefined,
    isBodyweight: isBw,
    isCardio
  };

  return snapshot;
}

export const ALLOWED_RESOLVED_SNAPSHOT_KEYS = new Set<string>([
  'formulaVersion',
  'variantResolved',
  'resolvedVariantId',
  'originalName',
  'category',
  'equipment',
  'primaryMuscleGroup',
  'primaryPattern',
  'secondaryPatterns',
  'secondaryMuscles',
  'jointImpact',
  'lumbarLoad',
  'axialLoad',
  'technicalComplexity',
  'eligibility',
  'eligibilityRestrictions',
  'allowedFormats',
  'eligibilityNotes',
  'prescriptions',
  'isBodyweight',
  'isCardio'
]);

export const ALLOWED_UNRESOLVED_SNAPSHOT_KEYS = new Set<string>([
  'formulaVersion',
  'variantResolved',
  'originalVariantId',
  'originalName'
]);

export function validateMetconMovementSemanticSnapshot(
  value: unknown,
  path: string
): string | null {
  if (!isPlainObject(value)) {
    return failValidation(path, 'atteso oggetto MetconMovementSemanticSnapshot');
  }
  if (value.formulaVersion !== 1) {
    return failValidation(`${path}.formulaVersion`, 'formulaVersion non supportata (atteso 1)');
  }
  if (typeof value.variantResolved !== 'boolean') {
    return failValidation(`${path}.variantResolved`, 'atteso booleano');
  }

  if (value.variantResolved === false) {
    for (const key of Object.keys(value)) {
      if (!ALLOWED_UNRESOLVED_SNAPSHOT_KEYS.has(key)) {
        return failValidation(
          `${path}.${key}`,
          'metadato non ammesso quando variantResolved è false (proprietà non consentita nello snapshot non risolto)'
        );
      }
    }
    if (value.originalVariantId !== undefined) {
      if (!isNonEmptyString(value.originalVariantId)) {
        return failValidation(`${path}.originalVariantId`, 'attesa stringa non vuota');
      }
    }
    if (value.originalName !== undefined) {
      if (!isNonEmptyString(value.originalName)) {
        return failValidation(`${path}.originalName`, 'attesa stringa non vuota');
      }
    }
    return null;
  }

  // Resolved snapshot validation
  for (const key of Object.keys(value)) {
    if (!ALLOWED_RESOLVED_SNAPSHOT_KEYS.has(key)) {
      return failValidation(
        `${path}.${key}`,
        'proprietà non consentita nello snapshot risolto'
      );
    }
  }

  // Mandatory fields for resolved snapshot:
  // 1. resolvedVariantId: stringa non vuota obbligatoria
  if (!isNonEmptyString(value.resolvedVariantId)) {
    return failValidation(
      `${path}.resolvedVariantId`,
      'resolvedVariantId obbligatorio (attesa stringa non vuota)'
    );
  }

  // 2. originalName: stringa non vuota obbligatoria
  if (!isNonEmptyString(value.originalName)) {
    return failValidation(
      `${path}.originalName`,
      'originalName obbligatorio (attesa stringa non vuota)'
    );
  }

  // 3. category: ExerciseCategory obbligatoria appartenente all\'insieme chiuso
  if (typeof value.category !== 'string' || !VALID_CATEGORIES.has(value.category as ExerciseCategory)) {
    return failValidation(`${path}.category`, 'categoria obbligatoria e valida');
  }

  // 4. equipment: EquipmentType obbligatorio appartenente all\'insieme chiuso
  if (typeof value.equipment !== 'string' || !VALID_EQUIPMENTS.has(value.equipment as EquipmentType)) {
    return failValidation(`${path}.equipment`, 'equipment obbligatorio e valido');
  }

  // 5. primaryMuscleGroup: MuscleGroup obbligatorio appartenente all\'insieme chiuso
  if (
    typeof value.primaryMuscleGroup !== 'string' ||
    !VALID_MUSCLE_GROUPS.has(value.primaryMuscleGroup as MuscleGroup)
  ) {
    return failValidation(
      `${path}.primaryMuscleGroup`,
      'primaryMuscleGroup obbligatorio e valido'
    );
  }

  // Optional domain properties validation
  if (value.primaryPattern !== undefined && !VALID_PATTERNS.has(value.primaryPattern as MovementPattern)) {
    return failValidation(`${path}.primaryPattern`, 'primaryPattern non valido');
  }
  if (value.secondaryPatterns !== undefined) {
    if (!Array.isArray(value.secondaryPatterns)) {
      return failValidation(`${path}.secondaryPatterns`, 'atteso array');
    }
    for (let i = 0; i < value.secondaryPatterns.length; i++) {
      const p = value.secondaryPatterns[i];
      if (!VALID_PATTERNS.has(p as MovementPattern)) {
        return failValidation(`${path}.secondaryPatterns[${i}]`, 'pattern non valido');
      }
    }
  }
  if (value.secondaryMuscles !== undefined) {
    if (!Array.isArray(value.secondaryMuscles)) {
      return failValidation(`${path}.secondaryMuscles`, 'atteso array');
    }
    for (let i = 0; i < value.secondaryMuscles.length; i++) {
      const m = value.secondaryMuscles[i];
      if (!VALID_MUSCLE_GROUPS.has(m as MuscleGroup)) {
        return failValidation(`${path}.secondaryMuscles[${i}]`, 'gruppo muscolare non valido');
      }
    }
  }
  if (value.jointImpact !== undefined && !VALID_JOINT_IMPACT.has(value.jointImpact as JointImpactLevel)) {
    return failValidation(`${path}.jointImpact`, 'jointImpact non valido');
  }
  if (value.lumbarLoad !== undefined && !VALID_STRESS_LOAD.has(value.lumbarLoad as StressLoadLevel)) {
    return failValidation(`${path}.lumbarLoad`, 'lumbarLoad non valido');
  }
  if (value.axialLoad !== undefined && !VALID_STRESS_LOAD.has(value.axialLoad as StressLoadLevel)) {
    return failValidation(`${path}.axialLoad`, 'axialLoad non valido');
  }
  if (
    value.technicalComplexity !== undefined &&
    !VALID_TECHNICAL_COMPLEXITY.has(value.technicalComplexity as TechnicalComplexityLevel)
  ) {
    return failValidation(`${path}.technicalComplexity`, 'technicalComplexity non valido');
  }
  if (value.eligibility !== undefined && !VALID_ELIGIBILITY.has(value.eligibility as MetconEligibilityStatus)) {
    return failValidation(`${path}.eligibility`, 'eligibility non valido');
  }
  if (value.eligibilityRestrictions !== undefined) {
    if (!Array.isArray(value.eligibilityRestrictions)) {
      return failValidation(`${path}.eligibilityRestrictions`, 'atteso array');
    }
    for (let i = 0; i < value.eligibilityRestrictions.length; i++) {
      const r = value.eligibilityRestrictions[i];
      if (!VALID_ELIGIBILITY_RESTRICTIONS.has(r as MetconEligibilityRestriction)) {
        return failValidation(`${path}.eligibilityRestrictions[${i}]`, 'restrizione non valida');
      }
    }
  }
  if (value.allowedFormats !== undefined) {
    if (!Array.isArray(value.allowedFormats)) {
      return failValidation(`${path}.allowedFormats`, 'atteso array');
    }
    for (let i = 0; i < value.allowedFormats.length; i++) {
      const f = value.allowedFormats[i];
      if (!VALID_ALLOWED_FORMATS.has(f as LegacyMetconProtocolType)) {
        return failValidation(`${path}.allowedFormats[${i}]`, 'formato metcon non valido');
      }
    }
  }
  if (value.eligibilityNotes !== undefined && typeof value.eligibilityNotes !== 'string') {
    return failValidation(`${path}.eligibilityNotes`, 'attesa stringa');
  }
  if (value.prescriptions !== undefined) {
    if (!Array.isArray(value.prescriptions)) {
      return failValidation(`${path}.prescriptions`, 'atteso array');
    }
    for (let i = 0; i < value.prescriptions.length; i++) {
      const rx = value.prescriptions[i];
      const rxPath = `${path}.prescriptions[${i}]`;
      if (!isPlainObject(rx)) {
        return failValidation(rxPath, 'atteso oggetto MetconPrescriptionRange');
      }
      if (!VALID_PRESCRIPTION_UNITS.has(rx.unit as MetconPrescriptionUnit)) {
        return failValidation(`${rxPath}.unit`, 'unità prescrizione non valida');
      }
      if (typeof rx.min !== 'number' || !Number.isFinite(rx.min) || Number.isNaN(rx.min) || rx.min <= 0) {
        return failValidation(`${rxPath}.min`, 'valore min non valido (atteso numero positivo finito)');
      }
      if (typeof rx.max !== 'number' || !Number.isFinite(rx.max) || Number.isNaN(rx.max) || rx.max < rx.min) {
        return failValidation(`${rxPath}.max`, 'valore max non valido (atteso numero finito >= min)');
      }
    }
  }
  if (value.isBodyweight !== undefined && typeof value.isBodyweight !== 'boolean') {
    return failValidation(`${path}.isBodyweight`, 'atteso booleano');
  }
  if (value.isCardio !== undefined && typeof value.isCardio !== 'boolean') {
    return failValidation(`${path}.isCardio`, 'atteso booleano');
  }

  return null;
}

/**
 * Classificatore puro per lo stato semantico di un movimento METCON.
 * Distingue rigorosamente:
 * - 'resolved' / 'S1-R': snapshot valido con variante risolta (dati storici disponibili)
 * - 'unresolved' / 'S1-U': snapshot valido con variante non risolta (incertezza storicamente registrata)
 * - 'legacy_missing' / 'S2': snapshot assente (record storico legacy senza snapshot)
 * - 'invalid' / 'S3': snapshot presente ma invalido o malformato
 *
 * Proprietà:
 * - Funzione pura: non legge catalogo, non muta input, non usa stato globale, nessun fallback opportunistico.
 * - Riutilizza direttamente la validazione di dominio validateMetconMovementSemanticSnapshot.
 */
export function classifyMetconMovementSemanticSnapshot(
  value: unknown
): MetconMovementSemanticClassification {
  if (value === undefined || value === null) {
    return {
      status: 'legacy_missing',
      category: 'S2'
    };
  }

  const error = validateMetconMovementSemanticSnapshot(value, 'semanticSnapshot');
  if (error !== null) {
    return {
      status: 'invalid',
      category: 'S3',
      error,
      rawSnapshot: value
    };
  }

  const snapshot = value as MetconMovementSemanticSnapshot;
  if (snapshot.variantResolved === true) {
    return {
      status: 'resolved',
      category: 'S1-R',
      snapshot
    };
  }

  return {
    status: 'unresolved',
    category: 'S1-U',
    snapshot
  };
}
