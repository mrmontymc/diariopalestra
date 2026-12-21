import type {
  ExerciseVariant,
  MetconConfig,
  MetconEligibilityRestriction,
  MetconEligibilityStatus,
  MetconEnvironmentRequirement,
  MetconEquipmentRequirementGroup,
  MetconEquipmentToken,
  MetconLoadMode,
  MetconUserInventory,
  TechnicalComplexityLevel,
} from '../types/workout';
import type { MetconContextAnalysis } from '../types/metconContext';
import {
  hasCompleteMetconEquipmentMetadata,
  isValidMetconEnvironmentRequirement,
  isValidMetconEquipmentToken,
  normalizeRedundancyGroup,
  normalizeVariantMetconMetadata,
  type NormalizedVariantMetconProfile,
} from './metconCatalog';
import { normalizeMetconUserInventory } from './metconInventory';

export const DEFAULT_METCON_USER_LEVEL: TechnicalComplexityLevel = 'intermediate';

export type HardFilterExclusionReason =
  | 'archived'
  | 'incomplete_metadata'
  | 'invalid_metadata'
  | 'not_eligible'
  | 'conditional_not_admitted'
  | 'format_incompatible'
  | 'specific_formats_missing_allowed_formats'
  | 'missing_valid_prescription'
  | 'inventory_unspecified'
  | 'inventory_conflicting'
  | 'inventory_invalid'
  | 'equipment_incompatible'
  | 'environment_incompatible'
  | 'load_mode_incompatible'
  | 'bodyweight_filter_mismatch'
  | 'explicit_context_restriction'
  | 'technical_level_excluded'
  | 'low_fatigue_context_unverifiable'
  | 'heavy_barbell_cycling_unverifiable'
  | 'machine_or_rack_setup_unsupported'
  | 'isolation_non_metcon_excluded'
  | 'redundancy_conflict';

export type HardFilterInventoryStatus =
  | 'specified'
  | 'unspecified'
  | 'conflicting'
  | 'invalid';

export interface HardFilterInventoryResolution {
  status: HardFilterInventoryStatus;
  availableEquipment: MetconEquipmentToken[] | null;
  availableEnvironment: MetconEnvironmentRequirement[] | null;
  reasons: string[];
}

export interface MetconHardFilterContext {
  inventory?: MetconUserInventory;
  contextAnalysis?: MetconContextAnalysis;
  format?: MetconConfig['type'];
  allowConditional?: boolean;
  bodyweightOnly?: boolean;
  userLevel?: TechnicalComplexityLevel;
  excludeHighImpactPostFatigue?: boolean;
  excludedRedundancyGroups?: readonly string[];
}

export interface HardFilterExcludedVariantDiagnostic {
  variantId: string;
  name: string;
  reasons: HardFilterExclusionReason[];
}

export interface MetconHardFilterReport {
  inventoryStatus: HardFilterInventoryStatus;
  availableEquipment: MetconEquipmentToken[] | null;
  availableEnvironment: MetconEnvironmentRequirement[] | null;
  totalEvaluated: number;
  admittedCount: number;
  admittedCardioCount: number;
  admittedFunctionalCount: number;
  /** Distinct number of excluded variants (totalEvaluated - admittedCount). */
  excludedVariantsCount: number;
  /**
   * Occurrences counted per exclusion reason across evaluated variants.
   * A single variant excluded for multiple independent reasons increments each
   * corresponding reason counter once; see `excludedVariantsCount` for distinct variants.
   */
  exclusionCountsByReason: Partial<Record<HardFilterExclusionReason, number>>;
  excludedVariants: HardFilterExcludedVariantDiagnostic[];
  warnings: string[];
}

export interface HardFilterVariantEvaluation {
  admitted: boolean;
  reasons: HardFilterExclusionReason[];
  variantId: string;
  name: string;
  isCardio: boolean;
  eligibility: MetconEligibilityStatus | 'unknown';
  redundancyGroup: string | null;
  normalizedProfile: NormalizedVariantMetconProfile;
}

export interface MetconHardFilterResult {
  inventoryResolution: HardFilterInventoryResolution;
  admittedVariants: ExerciseVariant[];
  admittedCardioVariants: ExerciseVariant[];
  admittedFunctionalVariants: ExerciseVariant[];
  evaluations: HardFilterVariantEvaluation[];
  report: MetconHardFilterReport;
}

const TECHNICAL_LEVEL_RANK: Readonly<Record<TechnicalComplexityLevel, number>> = {
  beginner: 1,
  intermediate: 2,
  advanced: 3,
};

const EXPLICIT_HIGH_IMPACT_LIMITATION_TOKENS = new Set<string>([
  'high_impact_excluded_post_fatigue',
  'no_high_impact',
  'exclude_high_impact',
  'low_impact_only',
]);

function compareAsciiStrings(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function setsEqual<T>(a: readonly T[], b: readonly T[]): boolean {
  const setA = new Set(a);
  const setB = new Set(b);
  if (setA.size !== setB.size) return false;
  for (const item of setA) {
    if (!setB.has(item)) return false;
  }
  return true;
}

function hasValidPrescriptions(
  prescriptions: NormalizedVariantMetconProfile['metadata'] extends infer M
    ? M extends { prescriptions?: infer P }
      ? P
      : never
    : never
): boolean {
  if (!Array.isArray(prescriptions) || prescriptions.length === 0) {
    return false;
  }
  return prescriptions.some(
    p =>
      Boolean(p) &&
      typeof p.min === 'number' &&
      typeof p.max === 'number' &&
      Number.isFinite(p.min) &&
      Number.isFinite(p.max) &&
      p.min > 0 &&
      p.max >= p.min &&
      ['ripetizioni', 'calorie', 'metri', 'secondi'].includes(p.unit)
  );
}

function validateSpecifiedInventoryInput(
  rawInventory: unknown
): {
  status: HardFilterInventoryStatus;
  equipment: MetconEquipmentToken[] | null;
  environment: MetconEnvironmentRequirement[] | null;
  reasons: string[];
} {
  if (rawInventory === undefined) {
    return {
      status: 'unspecified',
      equipment: null,
      environment: null,
      reasons: ['Inventario attrezzatura e ambiente non configurato (unspecified).'],
    };
  }

  if (rawInventory === null || !isPlainObject(rawInventory)) {
    return {
      status: 'invalid',
      equipment: null,
      environment: null,
      reasons: ['Inventario METCON strutturalmente non valido (atteso oggetto valido).'],
    };
  }

  if (rawInventory.availabilityState === 'unspecified') {
    const norm = normalizeMetconUserInventory(rawInventory);
    if (norm.hadInvalidFields) {
      return {
        status: 'invalid',
        equipment: null,
        environment: null,
        reasons: ['Inventario unspecified contiene campi incoerenti o non validi.'],
      };
    }
    return {
      status: 'unspecified',
      equipment: null,
      environment: null,
      reasons: ['Inventario attrezzatura e ambiente non configurato (unspecified).'],
    };
  }

  if (rawInventory.availabilityState !== 'specified') {
    return {
      status: 'invalid',
      equipment: null,
      environment: null,
      reasons: ['Stato disponibilità inventario non valido.'],
    };
  }

  if (
    !Array.isArray(rawInventory.availableEquipment) ||
    !Array.isArray(rawInventory.availableEnvironment)
  ) {
    return {
      status: 'invalid',
      equipment: null,
      environment: null,
      reasons: [
        'Inventario specified richiede array espliciti per availableEquipment e availableEnvironment.',
      ],
    };
  }

  const hasInvalidEqToken = rawInventory.availableEquipment.some(
    token => !isValidMetconEquipmentToken(token)
  );
  const hasInvalidEnvToken = rawInventory.availableEnvironment.some(
    token => !isValidMetconEnvironmentRequirement(token)
  );
  if (hasInvalidEqToken || hasInvalidEnvToken) {
    return {
      status: 'invalid',
      equipment: null,
      environment: null,
      reasons: [
        'Inventario contiene token attrezzatura o ambiente non riconosciuti: generazione bloccata per sicurezza.',
      ],
    };
  }

  const norm = normalizeMetconUserInventory(rawInventory);
  if (
    norm.inventory.availabilityState !== 'specified' ||
    !Array.isArray(norm.inventory.availableEquipment) ||
    !Array.isArray(norm.inventory.availableEnvironment)
  ) {
    return {
      status: 'invalid',
      equipment: null,
      environment: null,
      reasons: ['Normalizzazione inventario fallita.'],
    };
  }

  return {
    status: 'specified',
    equipment: [...norm.inventory.availableEquipment].sort(compareAsciiStrings),
    environment: [...norm.inventory.availableEnvironment].sort(compareAsciiStrings),
    reasons: [],
  };
}

function validateContextAnalysisEquipment(
  contextAnalysis: MetconContextAnalysis
): {
  status: HardFilterInventoryStatus;
  equipment: MetconEquipmentToken[] | null;
  environment: MetconEnvironmentRequirement[] | null;
  reasons: string[];
} {
  const eqBlock = contextAnalysis?.equipment;
  if (!eqBlock || typeof eqBlock !== 'object') {
    return {
      status: 'invalid',
      equipment: null,
      environment: null,
      reasons: ['Analisi contesto priva della sezione attrezzatura/ambiente.'],
    };
  }

  const hasConflictWarning = contextAnalysis.dataQuality?.warnings?.some(
    w =>
      w.code === 'inventory_direct_input_conflict' ||
      w.code === 'incomplete_direct_inventory_declaration' ||
      w.code === 'invalid_inventory_structure'
  );
  if (hasConflictWarning) {
    return {
      status: 'conflicting',
      equipment: null,
      environment: null,
      reasons: [
        'Analisi contesto segnala conflitto o struttura invalida nella dichiarazione inventario.',
      ],
    };
  }

  if (eqBlock.availabilityState === 'unspecified') {
    return {
      status: 'unspecified',
      equipment: null,
      environment: null,
      reasons: ['Inventario non configurato nel contesto (unspecified).'],
    };
  }

  if (eqBlock.availabilityState !== 'specified') {
    return {
      status: 'invalid',
      equipment: null,
      environment: null,
      reasons: ['Stato disponibilità attrezzatura nel contesto non valido.'],
    };
  }

  if (
    !Array.isArray(eqBlock.declaredAvailable) ||
    !Array.isArray(eqBlock.environmentAvailable)
  ) {
    return {
      status: 'invalid',
      equipment: null,
      environment: null,
      reasons: ['Contesto specified con array attrezzatura o ambiente mancanti.'],
    };
  }

  if (
    eqBlock.declaredAvailable.some(t => !isValidMetconEquipmentToken(t)) ||
    eqBlock.environmentAvailable.some(t => !isValidMetconEnvironmentRequirement(t))
  ) {
    return {
      status: 'invalid',
      equipment: null,
      environment: null,
      reasons: ['Contesto contiene token attrezzatura o ambiente non validi.'],
    };
  }

  return {
    status: 'specified',
    equipment: Array.from(new Set(eqBlock.declaredAvailable)).sort(compareAsciiStrings),
    environment: Array.from(new Set(eqBlock.environmentAvailable)).sort(compareAsciiStrings),
    reasons: [],
  };
}

/**
 * Resolves and validates inventory authority in fail-safe mode.
 *
 * Precedence & safety contract:
 * - Neither passed or `unspecified` -> `status: 'unspecified'` (zero candidates authorized).
 * - Malformed/non-array/unknown tokens -> `status: 'invalid'` (zero candidates authorized).
 * - Both `inventory` and `contextAnalysis` passed -> must agree completely on state,
 *   equipment tokens, and environment tokens; any discrepancy -> `status: 'conflicting'`
 *   (zero candidates authorized).
 */
export function resolveHardFilterInventory(
  inventory?: MetconUserInventory,
  contextAnalysis?: MetconContextAnalysis
): HardFilterInventoryResolution {
  const hasInventoryArg = inventory !== undefined;
  const hasContextArg = contextAnalysis !== undefined;

  // R1: options.inventory is the sole authoritative source for the generator's inventory.
  // If options.inventory is undefined, it is strictly unspecified.
  // The Context Analyzer must NOT serve as an implicit fallback or alternative source.
  if (!hasInventoryArg) {
    return {
      status: 'unspecified',
      availableEquipment: null,
      availableEnvironment: null,
      reasons: [
        hasContextArg && contextAnalysis?.equipment?.availabilityState === 'specified'
          ? 'Inventario esplicito non fornito: il generatore richiede che options.inventory sia configurato esplicitamente e non accetta sostituzioni implicite dal contesto.'
          : 'Inventario attrezzatura e ambiente non configurato (unspecified).',
      ],
    };
  }

  const invRes = validateSpecifiedInventoryInput(inventory);

  if (!hasContextArg) {
    return {
      status: invRes.status,
      availableEquipment: invRes.equipment,
      availableEnvironment: invRes.environment,
      reasons: invRes.reasons,
    };
  }

  const ctxRes = validateContextAnalysisEquipment(contextAnalysis);

  if (invRes.status === 'invalid' || ctxRes.status === 'invalid') {
    return {
      status: 'invalid',
      availableEquipment: null,
      availableEnvironment: null,
      reasons: Array.from(new Set([...invRes.reasons, ...ctxRes.reasons])),
    };
  }

  if (ctxRes.status === 'conflicting') {
    return {
      status: 'conflicting',
      availableEquipment: null,
      availableEnvironment: null,
      reasons: ctxRes.reasons,
    };
  }

  if (invRes.status !== ctxRes.status) {
    return {
      status: 'conflicting',
      availableEquipment: null,
      availableEnvironment: null,
      reasons: [
        `Conflitto tra inventario esplicito (${invRes.status}) e inventario del contesto (${ctxRes.status}).`,
      ],
    };
  }

  if (invRes.status === 'unspecified') {
    return {
      status: 'unspecified',
      availableEquipment: null,
      availableEnvironment: null,
      reasons: ['Inventario attrezzatura e ambiente non configurato (unspecified).'],
    };
  }

  const invEq = invRes.equipment ?? [];
  const ctxEq = ctxRes.equipment ?? [];
  const invEnv = invRes.environment ?? [];
  const ctxEnv = ctxRes.environment ?? [];

  if (!setsEqual(invEq, ctxEq) || !setsEqual(invEnv, ctxEnv)) {
    return {
      status: 'conflicting',
      availableEquipment: null,
      availableEnvironment: null,
      reasons: [
        'Conflitto tra inventario esplicito e inventario nel contextAnalysis (token attrezzatura o ambiente divergenti).',
      ],
    };
  }

  return {
    status: 'specified',
    availableEquipment: invEq,
    availableEnvironment: invEnv,
    reasons: [],
  };
}

/**
 * Pure OR-of-AND equipment predicate.
 * - `undefined` / non-array -> `false` (no permissive fallback)
 * - `[]` -> `true` (explicitly no equipment required)
 * - `[[a, b], [c]]` -> `true` iff `(has(a) && has(b)) || has(c)`
 * Never inspects `variant.equipment`.
 */
export function isEquipmentRequirementSatisfied(
  equipmentRequirements: readonly MetconEquipmentRequirementGroup[] | undefined | null,
  availableEquipment: readonly MetconEquipmentToken[]
): boolean {
  if (!Array.isArray(equipmentRequirements)) return false;
  if (equipmentRequirements.length === 0) return true;
  if (!Array.isArray(availableEquipment)) return false;

  const eqSet = new Set<MetconEquipmentToken>(availableEquipment);
  return equipmentRequirements.some(
    group =>
      Array.isArray(group) &&
      group.length > 0 &&
      group.every(token => isValidMetconEquipmentToken(token) && eqSet.has(token))
  );
}

/**
 * Pure AND environment predicate.
 * - `undefined` / non-array -> `false` (no permissive fallback)
 * - `[]` -> `true` (no special environment requirement)
 * - `['wall_support', ...]` -> `true` iff every requirement is present in `availableEnvironment`
 */
export function isEnvironmentRequirementSatisfied(
  environmentRequirements: readonly MetconEnvironmentRequirement[] | undefined | null,
  availableEnvironment: readonly MetconEnvironmentRequirement[]
): boolean {
  if (!Array.isArray(environmentRequirements)) return false;
  if (environmentRequirements.length === 0) return true;
  if (!Array.isArray(availableEnvironment)) return false;

  const envSet = new Set<MetconEnvironmentRequirement>(availableEnvironment);
  return environmentRequirements.every(
    req => isValidMetconEnvironmentRequirement(req) && envSet.has(req)
  );
}

/**
 * Validates loadMode semantics against equipmentRequirements and availableEquipment.
 * - `'none'` or `'optional'`: valid (equipmentRequirements are still enforced separately).
 * - `'required'`: requires non-empty `equipmentRequirements` satisfied by `availableEquipment`.
 */
export function isLoadModeCompatible(
  loadMode: MetconLoadMode | undefined,
  equipmentRequirements: readonly MetconEquipmentRequirementGroup[] | undefined | null,
  availableEquipment: readonly MetconEquipmentToken[]
): boolean {
  if (loadMode !== 'none' && loadMode !== 'optional' && loadMode !== 'required') {
    return false;
  }
  if (loadMode === 'required') {
    if (!Array.isArray(equipmentRequirements) || equipmentRequirements.length === 0) {
      return false;
    }
    return isEquipmentRequirementSatisfied(equipmentRequirements, availableEquipment);
  }
  return true;
}

export function shouldExcludeHighImpactPostFatigue(
  context: Pick<MetconHardFilterContext, 'contextAnalysis' | 'excludeHighImpactPostFatigue'>
): boolean {
  if (context.excludeHighImpactPostFatigue === true) {
    return true;
  }
  const cond = context.contextAnalysis?.contextualConditions;
  if (!cond) return false;
  if (cond.playedVolleyballFriday === true) {
    return true;
  }
  if (Array.isArray(cond.declaredLimitations)) {
    for (const rawLimitation of cond.declaredLimitations) {
      if (typeof rawLimitation !== 'string') continue;
      const normalized = rawLimitation.trim().toLowerCase();
      if (EXPLICIT_HIGH_IMPACT_LIMITATION_TOKENS.has(normalized)) {
        return true;
      }
    }
  }
  return false;
}

function resolveEffectiveUserLevel(
  userLevel: TechnicalComplexityLevel | undefined
): TechnicalComplexityLevel | null {
  if (userLevel === undefined) {
    return DEFAULT_METCON_USER_LEVEL;
  }
  return userLevel in TECHNICAL_LEVEL_RANK ? userLevel : null;
}

function isTechnicalComplexityCompatible(
  complexity: TechnicalComplexityLevel,
  restrictions: readonly MetconEligibilityRestriction[] | undefined,
  userLevel: TechnicalComplexityLevel | undefined
): boolean {
  const effectiveUserLevel = resolveEffectiveUserLevel(userLevel);
  if (!effectiveUserLevel) {
    return false;
  }
  if (
    restrictions?.includes('technical_skill_required') &&
    effectiveUserLevel !== 'advanced'
  ) {
    return false;
  }
  if (
    restrictions?.includes('heavy_barbell_cycling') &&
    TECHNICAL_LEVEL_RANK[effectiveUserLevel] < TECHNICAL_LEVEL_RANK.intermediate
  ) {
    return false;
  }
  return TECHNICAL_LEVEL_RANK[complexity] <= TECHNICAL_LEVEL_RANK[effectiveUserLevel];
}

export function evaluateCandidateHardConstraints(
  variant: ExerciseVariant,
  context: MetconHardFilterContext,
  resolvedInventory?: HardFilterInventoryResolution
): HardFilterVariantEvaluation {
  const inventoryResolution =
    resolvedInventory ?? resolveHardFilterInventory(context.inventory, context.contextAnalysis);
  const reasons: HardFilterExclusionReason[] = [];

  const variantId =
    typeof variant?.id === 'string' && variant.id.trim().length > 0
      ? variant.id.trim()
      : 'unknown_variant';
  const variantName =
    typeof variant?.name === 'string' && variant.name.trim().length > 0
      ? variant.name.trim()
      : variantId;

  if (variant?.isArchived === true) {
    reasons.push('archived');
  }

  const normalizedProfile = normalizeVariantMetconMetadata(variant);
  const isCardio =
    variant?.category === 'cardio' || normalizedProfile.primaryPattern === 'cyclic_cardio';

  if (normalizedProfile.source === 'invalid' || normalizedProfile.errors.length > 0) {
    reasons.push('invalid_metadata');
  } else if (
    !normalizedProfile.isComplete ||
    !normalizedProfile.metadata ||
    !hasCompleteMetconEquipmentMetadata(normalizedProfile.metadata)
  ) {
    reasons.push('incomplete_metadata');
  }

  const metadata = normalizedProfile.metadata;
  const redundancyGroup = normalizeRedundancyGroup(metadata?.redundancyGroup);

  if (metadata && normalizedProfile.isComplete) {
    if (metadata.eligibility === 'not_eligible') {
      reasons.push('not_eligible');
    } else if (metadata.eligibility === 'conditional' && context.allowConditional !== true) {
      reasons.push('conditional_not_admitted');
    }

    const restrictions = metadata.eligibilityRestrictions ?? [];
    const hasAllowedFormats =
      Array.isArray(metadata.allowedFormats) && metadata.allowedFormats.length > 0;

    if (
      context.format &&
      hasAllowedFormats &&
      !metadata.allowedFormats!.includes(context.format)
    ) {
      reasons.push('format_incompatible');
    }

    if (restrictions.includes('specific_formats_only')) {
      if (!hasAllowedFormats) {
        reasons.push('specific_formats_missing_allowed_formats');
      } else if (!context.format || !metadata.allowedFormats!.includes(context.format)) {
        reasons.push('format_incompatible');
      }
    }

    if (
      !hasValidPrescriptions(metadata.prescriptions ?? []) &&
      metadata.eligibility !== 'not_eligible'
    ) {
      reasons.push('missing_valid_prescription');
    }

    if (context.bodyweightOnly === true && metadata.loadMode !== 'none') {
      reasons.push('bodyweight_filter_mismatch');
    }

    if (
      shouldExcludeHighImpactPostFatigue(context) &&
      restrictions.includes('high_impact_excluded_post_fatigue')
    ) {
      reasons.push('explicit_context_restriction');
    }

    if (
      !isTechnicalComplexityCompatible(
        metadata.technicalComplexity,
        restrictions,
        context.userLevel
      )
    ) {
      reasons.push('technical_level_excluded');
    }

    // M.3.2.9.1: explicit evaluators for catalog eligibilityRestrictions.
    // allowConditional authorizes evaluating 'conditional' variants, NEVER bypassing restrictions.
    if (restrictions.includes('low_fatigue_context')) {
      // Fatigue/context scoring bridge does not exist yet (M.3.2.9.2+); never infer low fatigue
      // from absent data, empty session, or fatigueAdjustmentsApplied === false, nor unlock via L2.
      reasons.push('low_fatigue_context_unverifiable');
    }

    if (restrictions.includes('heavy_barbell_cycling')) {
      // Requires intensity, context, and composition evaluators not yet implemented.
      reasons.push('heavy_barbell_cycling_unverifiable');
    }

    if (restrictions.includes('machine_or_rack_setup')) {
      // Inventory has no autonomous rack/machine token ('bilanciere' does not imply rack).
      reasons.push('machine_or_rack_setup_unsupported');
    }

    if (restrictions.includes('isolation_non_metcon')) {
      reasons.push('isolation_non_metcon_excluded');
    }

    if (
      redundancyGroup &&
      Array.isArray(context.excludedRedundancyGroups) &&
      context.excludedRedundancyGroups.some(
        g => normalizeRedundancyGroup(g) === redundancyGroup
      )
    ) {
      reasons.push('redundancy_conflict');
    }

    if (
      hasCompleteMetconEquipmentMetadata(metadata) &&
      inventoryResolution.status === 'specified' &&
      inventoryResolution.availableEquipment !== null &&
      inventoryResolution.availableEnvironment !== null
    ) {
      const eqOk = isEquipmentRequirementSatisfied(
        metadata.equipmentRequirements,
        inventoryResolution.availableEquipment
      );
      if (!eqOk) {
        reasons.push('equipment_incompatible');
      }

      const envOk = isEnvironmentRequirementSatisfied(
        metadata.environmentRequirements,
        inventoryResolution.availableEnvironment
      );
      if (!envOk) {
        reasons.push('environment_incompatible');
      }

      const loadOk = isLoadModeCompatible(
        metadata.loadMode,
        metadata.equipmentRequirements,
        inventoryResolution.availableEquipment
      );
      if (!loadOk && eqOk) {
        reasons.push('load_mode_incompatible');
      } else if (
        metadata.loadMode !== 'none' &&
        metadata.loadMode !== 'optional' &&
        metadata.loadMode !== 'required'
      ) {
        reasons.push('load_mode_incompatible');
      }
    }
  }

  if (inventoryResolution.status === 'unspecified') {
    reasons.push('inventory_unspecified');
  } else if (inventoryResolution.status === 'conflicting') {
    reasons.push('inventory_conflicting');
  } else if (inventoryResolution.status === 'invalid') {
    reasons.push('inventory_invalid');
  }

  const dedupedReasons = Array.from(new Set(reasons));

  return {
    admitted: dedupedReasons.length === 0,
    reasons: dedupedReasons,
    variantId,
    name: variantName,
    isCardio,
    eligibility: normalizedProfile.eligibility,
    redundancyGroup,
    normalizedProfile,
  };
}

export function filterMetconCandidatesWithDiagnostics(
  variants: readonly ExerciseVariant[],
  context: MetconHardFilterContext
): MetconHardFilterResult {
  const inventoryResolution = resolveHardFilterInventory(
    context.inventory,
    context.contextAnalysis
  );

  // Canonicalize variant order by ASCII id for order-independent diagnostics & outputs
  const sortedVariants = [...variants].sort((a, b) => {
    const idA = typeof a?.id === 'string' ? a.id.trim() : '';
    const idB = typeof b?.id === 'string' ? b.id.trim() : '';
    const byId = compareAsciiStrings(idA, idB);
    if (byId !== 0) return byId;
    const nameA = typeof a?.name === 'string' ? a.name.trim() : '';
    const nameB = typeof b?.name === 'string' ? b.name.trim() : '';
    return compareAsciiStrings(nameA, nameB);
  });

  const admittedVariants: ExerciseVariant[] = [];
  const admittedCardioVariants: ExerciseVariant[] = [];
  const admittedFunctionalVariants: ExerciseVariant[] = [];
  const evaluations: HardFilterVariantEvaluation[] = [];
  const excludedVariants: HardFilterExcludedVariantDiagnostic[] = [];
  const exclusionCountsByReason: Partial<Record<HardFilterExclusionReason, number>> = {};

  for (const variant of sortedVariants) {
    const evalResult = evaluateCandidateHardConstraints(variant, context, inventoryResolution);
    evaluations.push(evalResult);

    if (evalResult.admitted) {
      admittedVariants.push(variant);
      if (evalResult.isCardio) {
        admittedCardioVariants.push(variant);
      } else {
        admittedFunctionalVariants.push(variant);
      }
    } else {
      excludedVariants.push({
        variantId: evalResult.variantId,
        name: evalResult.name,
        reasons: evalResult.reasons,
      });
      for (const reason of evalResult.reasons) {
        exclusionCountsByReason[reason] = (exclusionCountsByReason[reason] ?? 0) + 1;
      }
    }
  }

  const report: MetconHardFilterReport = {
    inventoryStatus: inventoryResolution.status,
    availableEquipment: inventoryResolution.availableEquipment,
    availableEnvironment: inventoryResolution.availableEnvironment,
    totalEvaluated: sortedVariants.length,
    admittedCount: admittedVariants.length,
    admittedCardioCount: admittedCardioVariants.length,
    admittedFunctionalCount: admittedFunctionalVariants.length,
    excludedVariantsCount: excludedVariants.length,
    exclusionCountsByReason,
    excludedVariants,
    warnings: [...inventoryResolution.reasons],
  };

  return {
    inventoryResolution,
    admittedVariants,
    admittedCardioVariants,
    admittedFunctionalVariants,
    evaluations,
    report,
  };
}
