import type { MetconContextAnalysis } from '../types/metconContext';
import type {
  ConditioningProfileRuleSet,
  MetconConstraintSet,
  MetconEngineContext,
  MetconEngineDiagnostic,
  MetconHardConstraintItem,
  MetconHighImpactExclusionSource,
  MetconRestrictionPolicies,
  MetconSoftPreferenceItem,
  MetconUnresolvedConstraintItem,
  NormalizedMetconGenerationRequest,
} from '../types/metconEngine';
import {
  isValidMetconEnvironmentRequirement,
  isValidMetconEquipmentToken,
} from './metconCatalog';
import { shouldExcludeHighImpactPostFatigue } from './metconHardFilter';

function compareAsciiStrings(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

function deepFreeze<T>(value: T): T {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (!Object.isFrozen(value)) {
    Object.freeze(value);
  }
  for (const key of Object.keys(value as Record<string, unknown>)) {
    const child = (value as Record<string, unknown>)[key];
    if (child !== null && typeof child === 'object') {
      deepFreeze(child);
    }
  }
  return value;
}

function setsEqual(a: readonly string[], b: readonly string[]): boolean {
  const setA = new Set(a);
  const setB = new Set(b);
  if (setA.size !== setB.size) return false;
  for (const item of setA) {
    if (!setB.has(item)) return false;
  }
  return true;
}

function buildMinimalHighImpactContextStub(params: {
  playedVolleyballFriday: boolean | null;
  declaredLimitations: readonly string[];
}): MetconContextAnalysis {
  return {
    contextualConditions: {
      playedVolleyballFriday: params.playedVolleyballFriday,
      fatigueAdjustmentsApplied: null,
      declaredLimitations: [...params.declaredLimitations],
      notes: [],
    },
  } as unknown as MetconContextAnalysis;
}

const DEFAULT_RESTRICTION_POLICIES: MetconRestrictionPolicies = Object.freeze({
  low_fatigue_context: 'unverifiable',
  heavy_barbell_cycling: 'requires_composition_evaluation',
  machine_or_rack_setup: 'unsupported_inventory_token',
  isolation_non_metcon: 'excluded',
  technical_skill_required: 'requires_advanced_level',
  high_impact_excluded_post_fatigue: 'active_if_flagged',
  specific_formats_only: 'requires_explicit_allowed_formats',
});

/**
 * Pure ConstraintBuilder separating:
 * - `hardConstraints`: inviolable rules (never compensated by scoring or profile).
 * - `softPreferences`: negotiable preferences (profile, target intensity, context exposures).
 * - `unresolvedConstraints`: unverifiable rules, missing/mismatched context, unspecified inputs.
 *
 * Reuses `shouldExcludeHighImpactPostFatigue()` from `metconHardFilter.ts` as single source of truth.
 * Produces zero `fatigueScore`, zero scoring weights, and zero physiological inferences.
 */
export function buildMetconConstraints(params: {
  request: NormalizedMetconGenerationRequest;
  context: MetconEngineContext;
  profile?: ConditioningProfileRuleSet | null;
}): MetconConstraintSet {
  const { request, context } = params;
  const suppliedProfile = params.profile ?? null;

  const hardConstraints: MetconHardConstraintItem[] = [];
  const softPreferences: MetconSoftPreferenceItem[] = [];
  const unresolvedConstraints: MetconUnresolvedConstraintItem[] = [];
  const diagnostics: MetconEngineDiagnostic[] = [];

  // 0a. Verify mode coherence between request and bridged context before touching context data.
  const isModeAligned = request.mode === context.requestedMode;
  const effectiveContextStatus = isModeAligned ? context.status : 'mode_mismatch';
  const contextCanExposeConditions =
    isModeAligned && (context.status === 'ready' || context.status === 'incomplete');

  if (!isModeAligned) {
    diagnostics.push({
      code: 'context_mode_mismatch',
      severity: 'error',
      field: 'context.requestedMode',
      message: `Disallineamento modalità tra richiesta ("${request.mode}") e contesto ("${context.requestedMode}"). Nessun dato o vincolo del contesto è stato applicato.`,
    });
    unresolvedConstraints.push({
      id: 'unresolved_context_mode_mismatch',
      key: 'context_analysis',
      status: 'mode_mismatch',
      origin: 'context',
      reason: `Disallineamento modalità tra richiesta ("${request.mode}") e contesto ("${context.requestedMode}").`,
    });
  }

  // 0b. Verify profile coherence between request.profileId and params.profile.
  let effectiveProfile: ConditioningProfileRuleSet | null = null;
  let hasProfileMismatch = false;
  if (request.profileId !== null && suppliedProfile === null) {
    hasProfileMismatch = true;
    diagnostics.push({
      code: 'invalid_profile_id',
      severity: 'error',
      field: 'profile',
      message: `La richiesta dichiara il profilo "${request.profileId}", ma il profilo corrispondente non è stato fornito. Nessun profilo sostitutivo applicato.`,
    });
    unresolvedConstraints.push({
      id: 'unresolved_profile_missing',
      key: 'profile',
      status: 'invalid_context',
      origin: 'profile',
      reason: `Profilo "${request.profileId}" dichiarato nella richiesta ma assente in ingresso.`,
    });
  } else if (request.profileId === null && suppliedProfile !== null) {
    hasProfileMismatch = true;
    diagnostics.push({
      code: 'invalid_profile_id',
      severity: 'error',
      field: 'profile',
      message: `Ricevuto profilo "${suppliedProfile.id}" non richiesto (request.profileId è null). Preferenze del profilo ignorate.`,
    });
    unresolvedConstraints.push({
      id: 'unresolved_unexpected_profile',
      key: 'profile',
      status: 'invalid_context',
      origin: 'profile',
      reason: `Profilo "${suppliedProfile.id}" ricevuto in ingresso mentre request.profileId è null.`,
    });
  } else if (
    request.profileId !== null &&
    suppliedProfile !== null &&
    suppliedProfile.id !== request.profileId
  ) {
    hasProfileMismatch = true;
    diagnostics.push({
      code: 'invalid_profile_id',
      severity: 'error',
      field: 'profile',
      message: `Disallineamento profilo: la richiesta dichiara "${request.profileId}", ma è stato fornito "${suppliedProfile.id}". Preferenze del profilo incoerente ignorate.`,
    });
    unresolvedConstraints.push({
      id: 'unresolved_profile_mismatch',
      key: 'profile',
      status: 'invalid_context',
      origin: 'profile',
      reason: `Disallineamento tra request.profileId ("${request.profileId}") e params.profile.id ("${suppliedProfile.id}").`,
    });
  } else {
    effectiveProfile = suppliedProfile;
  }

  // 1. Merge explicit limitations from request + context (never parsed from free-text notes).
  const mergedLimitations = Array.from(
    new Set([
      ...request.declaredLimitations,
      ...(contextCanExposeConditions ? context.contextualConditions.declaredLimitations : []),
    ])
  ).sort(compareAsciiStrings);

  // 2. Reuse single source of truth `shouldExcludeHighImpactPostFatigue()` from metconHardFilter.ts.
  const highImpactExclusionSources: MetconHighImpactExclusionSource[] = [];
  if (
    shouldExcludeHighImpactPostFatigue({
      excludeHighImpactPostFatigue: request.excludeHighImpactPostFatigue,
    })
  ) {
    highImpactExclusionSources.push('request_flag');
  }
  if (
    contextCanExposeConditions &&
    shouldExcludeHighImpactPostFatigue({
      contextAnalysis: buildMinimalHighImpactContextStub({
        playedVolleyballFriday: context.contextualConditions.playedVolleyballFriday,
        declaredLimitations: [],
      }),
    })
  ) {
    highImpactExclusionSources.push('played_volleyball_friday');
  }
  if (
    shouldExcludeHighImpactPostFatigue({
      contextAnalysis: buildMinimalHighImpactContextStub({
        playedVolleyballFriday: null,
        declaredLimitations: request.declaredLimitations,
      }),
    })
  ) {
    highImpactExclusionSources.push('declared_limitation_request');
  }
  if (
    contextCanExposeConditions &&
    shouldExcludeHighImpactPostFatigue({
      contextAnalysis: buildMinimalHighImpactContextStub({
        playedVolleyballFriday: null,
        declaredLimitations: context.contextualConditions.declaredLimitations,
      }),
    })
  ) {
    highImpactExclusionSources.push('declared_limitation_context');
  }

  const excludeHighImpactPostFatigue = shouldExcludeHighImpactPostFatigue({
    excludeHighImpactPostFatigue: request.excludeHighImpactPostFatigue,
    contextAnalysis: buildMinimalHighImpactContextStub({
      playedVolleyballFriday: contextCanExposeConditions
        ? context.contextualConditions.playedVolleyballFriday
        : null,
      declaredLimitations: mergedLimitations,
    }),
  });

  // 3. Hard constraints (strictly inviolable).
  hardConstraints.push({
    id: 'hard_user_technical_level_cap',
    kind: 'user_technical_level_cap',
    origin: request.userLevelSource === 'explicit' ? 'request' : 'safety_policy',
    description: `Escludere movimenti con complessità tecnica superiore a "${request.userLevel}".`,
    value: request.userLevel,
  });

  hardConstraints.push({
    id: 'hard_conditional_admission_gate',
    kind: 'conditional_admission_gate',
    origin: request.allowConditional ? 'request' : 'safety_policy',
    description: request.allowConditional
      ? 'Varianti conditional ammesse solo se tutte le restrizioni hard e i formati consentiti sono soddisfatti.'
      : 'Varianti conditional escluse per default finché allowConditional non è esplicito.',
    value: request.allowConditional,
  });

  if (request.preferredFormat && request.preferredFormat !== 'random') {
    hardConstraints.push({
      id: 'hard_allowed_format',
      kind: 'allowed_format',
      origin: 'request',
      description: `Il formato esplicito "${request.preferredFormat}" non può essere sostituito dal profilo.`,
      value: request.preferredFormat,
    });
  }

  if (request.bodyweightOnly) {
    hardConstraints.push({
      id: 'hard_bodyweight_only',
      kind: 'bodyweight_only',
      origin: 'request',
      description: 'Ammessi esclusivamente movimenti con loadMode "none".',
      value: true,
    });
  }

  if (excludeHighImpactPostFatigue) {
    hardConstraints.push({
      id: 'hard_exclude_high_impact_post_fatigue',
      kind: 'exclude_high_impact_post_fatigue',
      origin:
        highImpactExclusionSources.includes('request_flag') ||
        highImpactExclusionSources.includes('declared_limitation_request')
          ? 'request'
          : 'context',
      description:
        'Escludere movimenti marcati con restrizione high_impact_excluded_post_fatigue.',
      value: highImpactExclusionSources,
    });
    diagnostics.push({
      code: 'high_impact_exclusion_active',
      severity: 'info',
      field: 'excludeHighImpactPostFatigue',
      message: `Esclusione alto impatto post-fatica attiva (sorgenti: ${highImpactExclusionSources.join(', ')}).`,
    });
  }

  if (mergedLimitations.length > 0) {
    hardConstraints.push({
      id: 'hard_declared_limitations',
      kind: 'declared_limitation',
      origin: request.declaredLimitations.length > 0 ? 'request' : 'context',
      description:
        'Limitazioni esplicitamente dichiarate preservate a scopo informativo/diagnostico (solo i token espliciti di alto impatto attivano l’esclusione hard post-fatica).',
      value: mergedLimitations,
    });
  }

  if (request.excludedRedundancyGroups.length > 0) {
    hardConstraints.push({
      id: 'hard_excluded_redundancy_groups',
      kind: 'excluded_redundancy_group',
      origin: 'request',
      description: 'Gruppi di ridondanza esplicitamente esclusi dalla richiesta.',
      value: [...request.excludedRedundancyGroups],
    });
  }

  // Inventory authority check: request.inventory is the sole authority (never inferred from context).
  const reqInv = request.inventory;
  if (!reqInv || reqInv.availabilityState === 'unspecified') {
    unresolvedConstraints.push({
      id: 'unresolved_inventory_unspecified',
      key: 'inventory',
      status: 'unspecified_input',
      origin: 'request',
      reason:
        'Inventario attrezzatura/ambiente non specificato nella richiesta: nessuna inferenza automatica dal contesto o dal catalogo.',
    });
    diagnostics.push({
      code: 'inventory_unspecified_in_request',
      severity: 'warning',
      field: 'inventory',
      message:
        'Inventario non specificato nella richiesta: necessario prima della selezione candidati.',
    });
  } else if (
    reqInv.availabilityState !== 'specified' ||
    !Array.isArray(reqInv.availableEquipment) ||
    !Array.isArray(reqInv.availableEnvironment) ||
    reqInv.availableEquipment.some(t => !isValidMetconEquipmentToken(t)) ||
    reqInv.availableEnvironment.some(t => !isValidMetconEnvironmentRequirement(t))
  ) {
    unresolvedConstraints.push({
      id: 'unresolved_inventory_invalid',
      key: 'inventory',
      status: 'invalid_context',
      origin: 'request',
      reason:
        'Inventario nella richiesta strutturalmente non valido o con token non riconosciuti.',
    });
    diagnostics.push({
      code: 'inventory_invalid_in_request',
      severity: 'error',
      field: 'inventory',
      message: 'Inventario nella richiesta non valido.',
    });
  } else {
    const reqEq = Array.from(new Set(reqInv.availableEquipment)).sort(compareAsciiStrings);
    const reqEnv = Array.from(new Set(reqInv.availableEnvironment)).sort(compareAsciiStrings);
    const ctxEq = context.equipmentContext;

    const hasInventoryConflict =
      contextCanExposeConditions &&
      ctxEq !== null &&
      ctxEq.availabilityState === 'specified' &&
      Array.isArray(ctxEq.declaredAvailable) &&
      Array.isArray(ctxEq.environmentAvailable) &&
      (!setsEqual(reqEq, ctxEq.declaredAvailable) ||
        !setsEqual(reqEnv, ctxEq.environmentAvailable));

    if (hasInventoryConflict) {
      unresolvedConstraints.push({
        id: 'unresolved_inventory_conflict',
        key: 'inventory',
        status: 'invalid_context',
        origin: 'context',
        reason:
          'Conflitto tra inventario esplicito della richiesta e inventario dichiarato nel contesto.',
      });
      diagnostics.push({
        code: 'inventory_conflicting_with_context',
        severity: 'error',
        field: 'inventory',
        message:
          'Inventario nella richiesta in conflitto con inventario del contesto: generazione non autorizzata.',
      });
    } else {
      hardConstraints.push({
        id: 'hard_inventory_required',
        kind: 'inventory_required',
        origin: 'request',
        description:
          'Richiesti esclusivamente movimenti compatibili con attrezzatura e ambiente dichiarati nella richiesta.',
        value: [...reqEq, ...reqEnv.map(e => `env:${e}`)],
      });
    }
  }

  // Catalog restriction policies (kept explicit; never softened or bypassed).
  hardConstraints.push({
    id: 'hard_policy_isolation_non_metcon',
    kind: 'restriction_evaluation_policy',
    origin: 'catalog_restriction',
    description: 'Movimenti marcati isolation_non_metcon sono sempre esclusi.',
    value: DEFAULT_RESTRICTION_POLICIES.isolation_non_metcon,
  });

  hardConstraints.push({
    id: 'hard_policy_machine_or_rack_setup',
    kind: 'restriction_evaluation_policy',
    origin: 'catalog_restriction',
    description:
      'Movimenti marcati machine_or_rack_setup non sono supportati senza token inventario dedicato.',
    value: DEFAULT_RESTRICTION_POLICIES.machine_or_rack_setup,
  });

  hardConstraints.push({
    id: 'hard_policy_technical_skill_required',
    kind: 'restriction_evaluation_policy',
    origin: 'catalog_restriction',
    description:
      'Movimenti marcati technical_skill_required richiedono esplicitamente userLevel "advanced".',
    value: DEFAULT_RESTRICTION_POLICIES.technical_skill_required,
  });

  hardConstraints.push({
    id: 'hard_policy_specific_formats_only',
    kind: 'restriction_evaluation_policy',
    origin: 'catalog_restriction',
    description:
      'Movimenti marcati specific_formats_only richiedono allowedFormats esplicito e compatibile.',
    value: DEFAULT_RESTRICTION_POLICIES.specific_formats_only,
  });

  // Unverifiable & composition-level catalog restrictions stay in unresolvedConstraints
  // and remain unconditionally blocked by the shared hard-filter evaluator.
  unresolvedConstraints.push({
    id: 'unresolved_low_fatigue_context',
    key: 'low_fatigue_context',
    status: 'unverifiable',
    origin: 'catalog_restriction',
    restriction: 'low_fatigue_context',
    reason:
      'La restrizione low_fatigue_context resta non verificabile in assenza di criteri validati ed è bloccata incondizionatamente dal valutatore hard: non viene dedotta da dati assenti o fatigueAdjustmentsApplied === false.',
  });
  diagnostics.push({
    code: 'restriction_unverifiable',
    severity: 'info',
    field: 'restrictionPolicies.low_fatigue_context',
    message:
      'low_fatigue_context mantenuta come "unverifiable" e bloccata incondizionatamente dal valutatore hard.',
  });

  unresolvedConstraints.push({
    id: 'unresolved_heavy_barbell_cycling',
    key: 'heavy_barbell_cycling',
    status: 'requires_composition_evaluation',
    origin: 'catalog_restriction',
    restriction: 'heavy_barbell_cycling',
    reason:
      'La restrizione heavy_barbell_cycling richiede valutazione congiunta di intensità, contesto e composizione in una fase successiva e resta bloccata incondizionatamente dal valutatore hard.',
  });
  diagnostics.push({
    code: 'restriction_requires_composition',
    severity: 'info',
    field: 'restrictionPolicies.heavy_barbell_cycling',
    message:
      'heavy_barbell_cycling mantenuta come "requires_composition_evaluation" e bloccata incondizionatamente dal valutatore hard.',
  });

  // 4. Context status diagnostics into unresolvedConstraints.
  if (isModeAligned) {
    if (context.status === 'mode_mismatch') {
      unresolvedConstraints.push({
        id: 'unresolved_context_mode_mismatch',
        key: 'context_analysis',
        status: 'mode_mismatch',
        origin: 'context',
        reason: `Disallineamento modalità contesto (richiesto "${context.requestedMode}", ricevuto "${context.sourceMode ?? 'null'}").`,
      });
    } else if (context.status === 'invalid_analysis') {
      unresolvedConstraints.push({
        id: 'unresolved_context_invalid',
        key: 'context_analysis',
        status: 'invalid_context',
        origin: 'context',
        reason: 'Analisi contestuale non valida: nessuna esposizione trasferita nei vincoli.',
      });
    } else if (context.status === 'missing_analysis' && context.requestedMode !== 'standalone') {
      unresolvedConstraints.push({
        id: 'unresolved_context_missing',
        key: 'context_analysis',
        status: 'missing_data',
        origin: 'context',
        reason: `Analisi contestuale mancante per la modalità "${context.requestedMode}".`,
      });
    } else if (context.status === 'incomplete') {
      unresolvedConstraints.push({
        id: 'unresolved_context_incomplete',
        key: 'context_analysis',
        status: 'missing_data',
        origin: 'context',
        reason:
          'Analisi contestuale incompleta o parziale: i dati mancanti non sono convertiti in 0 né compensati da stime.',
      });
    }
  }

  if (
    contextCanExposeConditions &&
    context.dataQuality.hasIncompleteOrUnresolvedSnapshots
  ) {
    unresolvedConstraints.push({
      id: 'unresolved_metcon_snapshots',
      key: 'metcon_snapshots',
      status: 'missing_data',
      origin: 'context',
      reason:
        'Alcuni movimenti METCON nel contesto hanno snapshot S1-U, S2 o S3: la loro semantica resta non determinabile.',
    });
  }

  // 5. Soft preferences (NEVER promoted to hardConstraints).
  if (request.intensity !== null) {
    softPreferences.push({
      id: 'soft_target_intensity',
      kind: 'target_intensity',
      origin: 'request',
      description: `Intensità/densità target richiesta: "${request.intensity}" (disaccoppiata dal livello tecnico).`,
      target: request.intensity,
    });
  } else {
    unresolvedConstraints.push({
      id: 'unresolved_intensity_unspecified',
      key: 'intensity',
      status: 'unspecified_input',
      origin: 'request',
      reason: 'Intensità target non specificata: nessun valore implicito inventato.',
    });
  }

  if (effectiveProfile === null) {
    if (!hasProfileMismatch && request.mode !== 'standalone') {
      unresolvedConstraints.push({
        id: 'unresolved_profile_unspecified',
        key: 'profileId',
        status: 'unspecified_input',
        origin: 'request',
        reason: `Nessun profilo di condizionamento specificato in modalità "${request.mode}": nessuna inferenza automatica.`,
      });
    }
  } else {
    softPreferences.push({
      id: 'soft_profile_preferred_formats',
      kind: 'profile_preferred_formats',
      origin: 'profile',
      description: `Formati preferiti dal profilo "${effectiveProfile.id}" (non sovrascrivono una scelta esplicita).`,
      target: [...effectiveProfile.preferredFormats],
    });
    softPreferences.push({
      id: 'soft_profile_work_rest_character',
      kind: 'profile_work_rest_character',
      origin: 'profile',
      description: `Carattere lavoro/recupero preferito dal profilo "${effectiveProfile.id}".`,
      target: effectiveProfile.workRestCharacter,
    });
    softPreferences.push({
      id: 'soft_profile_preferred_patterns',
      kind: 'profile_preferred_patterns',
      origin: 'profile',
      description: `Pattern motori primari preferiti dal profilo "${effectiveProfile.id}".`,
      target: [...effectiveProfile.preferredPatterns],
    });
    softPreferences.push({
      id: 'soft_profile_secondary_patterns',
      kind: 'profile_secondary_patterns',
      origin: 'profile',
      description: `Pattern motori secondari preferiti dal profilo "${effectiveProfile.id}".`,
      target: [...effectiveProfile.secondaryPatterns],
    });
    softPreferences.push({
      id: 'soft_profile_cyclic_cardio',
      kind: 'profile_cyclic_cardio',
      origin: 'profile',
      description: `Preferenza lavoro ciclico per il profilo "${effectiveProfile.id}".`,
      target: {
        prefersCyclicCardio: effectiveProfile.prefersCyclicCardio,
        role: effectiveProfile.cyclicCardioRole,
      },
    });
    softPreferences.push({
      id: 'soft_profile_complexity_preference',
      kind: 'profile_complexity_preference',
      origin: 'profile',
      description: `Preferenza di complessità tecnica per il profilo "${effectiveProfile.id}" (subordinata al cap utente).`,
      target: effectiveProfile.complexityPreference,
    });
    softPreferences.push({
      id: 'soft_profile_stress_preferences',
      kind: 'profile_stress_preferences',
      origin: 'profile',
      description: `Preferenze dichiarative di impatto/carico per il profilo "${effectiveProfile.id}" (non hard).`,
      target: {
        preferredMaxJointImpact: effectiveProfile.stressPreferences.preferredMaxJointImpact,
        preferredMaxLumbarLoad: effectiveProfile.stressPreferences.preferredMaxLumbarLoad,
        preferredMaxAxialLoad: effectiveProfile.stressPreferences.preferredMaxAxialLoad,
      },
    });
    softPreferences.push({
      id: 'soft_profile_muscle_focus',
      kind: 'profile_muscle_focus',
      origin: 'profile',
      description: `Indirizzo distributivo muscolare preferito dal profilo "${effectiveProfile.id}".`,
      target: effectiveProfile.muscleFocusHint,
    });

    if (
      request.preferredFormat &&
      request.preferredFormat !== 'random' &&
      !effectiveProfile.preferredFormats.includes(
        request.preferredFormat as (typeof effectiveProfile.preferredFormats)[number]
      )
    ) {
      diagnostics.push({
        code: 'profile_format_mismatch_soft',
        severity: 'info',
        field: 'preferredFormat',
        message: `Il formato esplicito "${request.preferredFormat}" non rientra tra quelli preferiti del profilo "${effectiveProfile.id}": la scelta esplicita resta preservata.`,
      });
    }
  }

  // Contextual soft preferences (strictly separated executed vs planned; no fatigue scores).
  if (
    contextCanExposeConditions &&
    (context.requestedMode === 'executed' || context.requestedMode === 'planned')
  ) {
    const contextLabel =
      context.requestedMode === 'executed' ? 'eseguito' : 'pianificato';

    if (context.patternExposures.length > 0) {
      softPreferences.push({
        id: 'soft_context_pattern_exposure',
        kind: 'context_pattern_exposure_to_consider',
        origin: 'context',
        description: `Pattern motori osservati nel contesto ${contextLabel} (nessuna esclusione automatica, nessuna deduzione fisiologica).`,
        target: context.patternExposures.map(p => p.pattern),
      });
    }

    if (context.muscleExposures.length > 0) {
      softPreferences.push({
        id: 'soft_context_muscle_exposure',
        kind: 'context_muscle_exposure_to_consider',
        origin: 'context',
        description: `Gruppi muscolari osservati nel contesto ${contextLabel} (valutazione graduale demandata alla fase di scoring).`,
        target: context.muscleExposures.map(m => m.muscleGroup),
      });
    }

    if (context.cardio && context.cardio.activities.length > 0) {
      softPreferences.push({
        id: 'soft_context_cardio_presence',
        kind: 'context_cardio_presence_to_consider',
        origin: 'context',
        description: `Attività cardio presente nel contesto ${contextLabel} (${context.cardio.activities.length}).`,
        target: {
          mode: context.requestedMode,
          activitiesCount: String(context.cardio.activities.length),
        },
      });
    }

    if (context.metcon && context.metcon.present) {
      softPreferences.push({
        id: 'soft_context_metcon_presence',
        kind: 'context_metcon_presence_to_consider',
        origin: 'context',
        description: `Attività METCON presente nel contesto ${contextLabel} (classificazione: ${context.metcon.semanticClassificationStatus}).`,
        target: {
          mode: context.requestedMode,
          executionState: context.metcon.executionState,
          semanticClassificationStatus: context.metcon.semanticClassificationStatus,
        },
      });
    }
  }

  return deepFreeze({
    mode: request.mode,
    contextStatus: effectiveContextStatus,
    profileId: request.profileId,
    userLevel: request.userLevel,
    excludeHighImpactPostFatigue,
    highImpactExclusionSources,
    declaredLimitations: mergedLimitations,
    excludedRedundancyGroups: [...request.excludedRedundancyGroups],
    restrictionPolicies: DEFAULT_RESTRICTION_POLICIES,
    hardConstraints,
    softPreferences,
    unresolvedConstraints,
    diagnostics,
  });
}
