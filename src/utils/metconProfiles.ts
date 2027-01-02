import type {
  ConditioningProfileId,
  ConditioningProfileRuleSet,
  LegacyMetconIntensityInput,
  MetconEngineDiagnostic,
  MetconEngineResolution,
  MetconGenerationRequest,
  MetconIntensityInput,
  MetconIntensityLevel,
  MetconIntensityResolution,
  MetconMissingAthleticCapacityDeclaration,
  MetconMovementCountValue,
  MetconEffectiveIntensityState,
  MetconPrescriptionDimensionContract,
  MetconProfileResolution,
  NormalizedMetconGenerationRequest,
} from '../types/metconEngine';
import type { MetconContextMode } from '../types/metconContext';
import type {
  MetconEmomMode,
  MetconProtocolType,
  TechnicalComplexityLevel,
} from '../types/workout';
import {
  METCON_FORMAT_TYPES,
  TECHNICAL_COMPLEXITY_LEVELS,
} from './metconCatalog';
import { DEFAULT_METCON_USER_LEVEL } from './metconHardFilter';
import { normalizeGeneratorSeed } from './metconSeed';
import { VALID_METCON_EMOM_MODES } from './metconTiming';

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

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function compareAsciiStrings(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

function cloneInventorySnapshot(
  rawInventory: unknown
): NormalizedMetconGenerationRequest['inventory'] {
  if (rawInventory === undefined) return undefined;
  if (rawInventory === null || typeof rawInventory !== 'object' || Array.isArray(rawInventory)) {
    return rawInventory as NormalizedMetconGenerationRequest['inventory'];
  }
  const src = rawInventory as Record<string, unknown>;
  const cloned: Record<string, unknown> = { ...src };
  if (Array.isArray(src.availableEquipment)) {
    cloned.availableEquipment = [...src.availableEquipment];
  }
  if (Array.isArray(src.availableEnvironment)) {
    cloned.availableEnvironment = [...src.availableEnvironment];
  }
  return cloned as unknown as NormalizedMetconGenerationRequest['inventory'];
}

function normalizeStringList(
  raw: unknown,
  field: string,
  code: 'invalid_declared_limitations' | 'invalid_excluded_redundancy_groups',
  lowercase: boolean
):
  | { ok: true; value: readonly string[] }
  | { ok: false; diagnostic: MetconEngineDiagnostic } {
  if (raw === undefined) {
    return { ok: true, value: Object.freeze([]) };
  }
  if (!Array.isArray(raw)) {
    return {
      ok: false,
      diagnostic: {
        code,
        severity: 'error',
        field,
        message: `Campo "${field}" non valido: atteso array di stringhe non vuote.`,
      },
    };
  }
  const normalizedSet = new Set<string>();
  for (const entry of raw) {
    if (typeof entry !== 'string' || entry.trim().length === 0) {
      return {
        ok: false,
        diagnostic: {
          code,
          severity: 'error',
          field,
          message: `Campo "${field}" contiene un elemento non valido (attesa stringa non vuota).`,
        },
      };
    }
    const trimmed = entry.trim();
    normalizedSet.add(lowercase ? trimmed.toLowerCase() : trimmed);
  }
  return {
    ok: true,
    value: Object.freeze(Array.from(normalizedSet).sort(compareAsciiStrings)),
  };
}

export const DEFAULT_STANDALONE_CONDITIONING_PROFILE_ID: ConditioningProfileId =
  'aerobic_endurance';

export const CONDITIONING_PROFILE_IDS: readonly ConditioningProfileId[] =
  Object.freeze([
    'aerobic_endurance',
    'metabolic_threshold',
    'strength_endurance',
    'power_sprint',
    'low_impact_aerobic',
  ] as const);

export const METCON_INTENSITY_LEVELS: readonly MetconIntensityLevel[] =
  Object.freeze(['controlled', 'challenging', 'peak'] as const);

export const LEGACY_METCON_INTENSITY_MAP: Readonly<
  Record<LegacyMetconIntensityInput, MetconIntensityLevel>
> = Object.freeze({
  moderate: 'controlled',
  high: 'challenging',
  beast: 'peak',
});

/**
 * Maximum distinct movements (functional + cardio) allowed in a newly generated METCON request (MCP-1 / D1).
 * This is a ceiling, never a target, preset, or minimum requirement.
 */
export const METCON_MAX_TOTAL_MOVEMENTS = 6 as const;

export interface MetconComponentCardinalityBound {
  readonly mode: 'explicit' | 'adaptive';
  readonly exact: MetconMovementCountValue | null;
  readonly maxAllowed: MetconMovementCountValue;
}

export interface MetconRequestedCardinalityBounds {
  readonly functional: MetconComponentCardinalityBound;
  readonly cardio: MetconComponentCardinalityBound;
}

function isValidMovementCountValue(value: unknown): value is MetconMovementCountValue {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= METCON_MAX_TOTAL_MOVEMENTS
  );
}

/**
 * Derives explicit vs adaptive cardinality bounds from a normalized request (MCP-1).
 * Never stores or introduces a third independent `totalMovementCount` property.
 * Keeps `null` (unspecified/adaptive) strictly distinct from `0` (explicit zero).
 */
export function deriveRequestedCardinalityBounds(
  cardinality: Pick<NormalizedMetconGenerationRequest, 'functionalCount' | 'cardioCount'>
): MetconRequestedCardinalityBounds {
  const { functionalCount, cardioCount } = cardinality;
  const maxFunctional =
    functionalCount !== null
      ? functionalCount
      : ((cardioCount !== null
          ? Math.max(0, METCON_MAX_TOTAL_MOVEMENTS - cardioCount)
          : METCON_MAX_TOTAL_MOVEMENTS) as MetconMovementCountValue);
  const maxCardio =
    cardioCount !== null
      ? cardioCount
      : ((functionalCount !== null
          ? Math.max(0, METCON_MAX_TOTAL_MOVEMENTS - functionalCount)
          : METCON_MAX_TOTAL_MOVEMENTS) as MetconMovementCountValue);

  return deepFreeze({
    functional: {
      mode: functionalCount !== null ? 'explicit' : 'adaptive',
      exact: functionalCount,
      maxAllowed: maxFunctional,
    },
    cardio: {
      mode: cardioCount !== null ? 'explicit' : 'adaptive',
      exact: cardioCount,
      maxAllowed: maxCardio,
    },
  });
}

/**
 * Derives the total distinct movement count strictly when BOTH component counts are explicit.
 * Returns `null` when either component is unspecified (`null`), never coercing missing values to `0`.
 */
export function deriveExplicitTotalMovementCount(
  cardinality: Pick<NormalizedMetconGenerationRequest, 'functionalCount' | 'cardioCount'>
): number | null {
  if (cardinality.functionalCount === null || cardinality.cardioCount === null) {
    return null;
  }
  return cardinality.functionalCount + cardinality.cardioCount;
}

const VALID_MODES = new Set<MetconContextMode>(['standalone', 'executed', 'planned']);
const VALID_PROFILE_ID_SET = new Set<string>(CONDITIONING_PROFILE_IDS);
const VALID_CANONICAL_INTENSITY_SET = new Set<string>(METCON_INTENSITY_LEVELS);
const VALID_TECHNICAL_LEVEL_SET = new Set<string>(TECHNICAL_COMPLEXITY_LEVELS);
const VALID_FORMAT_SET = new Set<string>(METCON_FORMAT_TYPES);
const VALID_REQUEST_FORMAT_SET = new Set<string>([
  ...METCON_FORMAT_TYPES,
  'interval',
]);

export const CONDITIONING_PROFILE_REGISTRY: Readonly<
  Record<ConditioningProfileId, ConditioningProfileRuleSet>
> = deepFreeze({
  aerobic_endurance: {
    id: 'aerobic_endurance',
    label: 'Resistenza aerobica',
    targetStimulus:
      'Capacità aerobica, continuità dello sforzo e gestione sostenibile del ritmo.',
    preferredFormats: ['amrap', 'emom', 'rounds_cap'],
    workRestCharacter: 'continuous_sustainable',
    preferredPatterns: ['cyclic_cardio', 'locomotion', 'squat', 'hinge'],
    secondaryPatterns: ['core_stability', 'push_horizontal', 'pull_horizontal'],
    prefersCyclicCardio: true,
    cyclicCardioRole: 'core',
    complexityPreference: 'keep_accessible',
    stressPreferences: {
      preferredMaxJointImpact: 'moderate',
      preferredMaxLumbarLoad: 'moderate',
      preferredMaxAxialLoad: 'moderate',
    },
    muscleFocusHint: 'distributed',
    notes: [
      'Preferenze dichiarative: non impongono esclusioni hard né soglie fisiologiche.',
      'Non modifica formati o livello tecnico richiesti esplicitamente.',
    ],
  },
  metabolic_threshold: {
    id: 'metabolic_threshold',
    label: 'Soglia metabolica',
    targetStimulus:
      'Densità elevata, sforzo sostenuto impegnativo e transizioni contenute.',
    preferredFormats: ['for_time', 'amrap', 'rounds_cap', 'emom'],
    workRestCharacter: 'high_density_minimal_rest',
    preferredPatterns: [
      'cyclic_cardio',
      'ballistic_power',
      'squat',
      'push_vertical',
    ],
    secondaryPatterns: ['hinge', 'pull_vertical', 'locomotion', 'core_dynamic'],
    prefersCyclicCardio: true,
    cyclicCardioRole: 'complementary',
    complexityPreference: 'balanced',
    stressPreferences: {
      preferredMaxJointImpact: 'high',
      preferredMaxLumbarLoad: 'moderate',
      preferredMaxAxialLoad: 'moderate',
    },
    muscleFocusHint: 'posterior_and_conditioning',
    notes: [
      'La preferenza di densità non alza automaticamente il livello tecnico utente.',
      'Non abilita movimenti ad alto impatto in presenza di limitazioni esplicite.',
    ],
  },
  strength_endurance: {
    id: 'strength_endurance',
    label: 'Resistenza alla forza',
    targetStimulus:
      'Qualità esecutiva sotto volume su combinazioni di pattern di forza e condizionamento.',
    preferredFormats: ['emom', 'rounds_cap', 'for_time', 'amrap'],
    workRestCharacter: 'volume_controlled_transitions',
    preferredPatterns: [
      'squat',
      'hinge',
      'push_horizontal',
      'push_vertical',
      'pull_horizontal',
      'pull_vertical',
    ],
    secondaryPatterns: ['lunge', 'carry', 'core_stability'],
    prefersCyclicCardio: false,
    cyclicCardioRole: 'optional',
    complexityPreference: 'balanced',
    stressPreferences: {
      preferredMaxJointImpact: 'moderate',
      preferredMaxLumbarLoad: 'moderate',
      preferredMaxAxialLoad: 'moderate',
    },
    muscleFocusHint: 'local_muscular_endurance',
    notes: [
      'Il lavoro ciclico è opzionale e non viene imposto come obbligatorio.',
      'Restrizioni di catalogo (es. heavy_barbell_cycling) restano soggette alle verifiche dedicate.',
    ],
  },
  power_sprint: {
    id: 'power_sprint',
    label: 'Potenza e sprint',
    targetStimulus:
      'Potenza, esplosività e intervalli brevi con recuperi coerenti rispetto allo stimolo.',
    preferredFormats: ['tabata', 'emom', 'for_time'],
    workRestCharacter: 'short_burst_high_rest',
    preferredPatterns: [
      'ballistic_power',
      'olympic_lift',
      'locomotion',
      'cyclic_cardio',
    ],
    secondaryPatterns: ['squat', 'push_vertical', 'core_dynamic'],
    prefersCyclicCardio: true,
    cyclicCardioRole: 'complementary',
    complexityPreference: 'allow_higher_if_permitted',
    stressPreferences: {
      preferredMaxJointImpact: 'high',
      preferredMaxLumbarLoad: 'high',
      preferredMaxAxialLoad: 'moderate',
    },
    muscleFocusHint: 'explosive_full_body',
    notes: [
      'Preferire potenza o movimenti complessi non aggira mai il cap tecnico utente.',
      'Resta soggetto ai gate di sicurezza e alle restrizioni hard del catalogo.',
    ],
  },
  low_impact_aerobic: {
    id: 'low_impact_aerobic',
    label: 'Aerobico a basso impatto',
    targetStimulus:
      'Lavoro aerobico controllato con attenzione al contenimento di impatto articolare, carico lombare e assiale.',
    preferredFormats: ['emom', 'amrap', 'rounds_cap'],
    workRestCharacter: 'controlled_low_impact_steady',
    preferredPatterns: ['cyclic_cardio', 'carry', 'core_stability', 'lunge'],
    secondaryPatterns: ['push_horizontal', 'pull_horizontal', 'squat'],
    prefersCyclicCardio: true,
    cyclicCardioRole: 'core',
    complexityPreference: 'keep_accessible',
    stressPreferences: {
      preferredMaxJointImpact: 'low',
      preferredMaxLumbarLoad: 'low',
      preferredMaxAxialLoad: 'low',
    },
    muscleFocusHint: 'low_impact_distributed',
    notes: [
      'Le preferenze di basso impatto/carico non sostituiscono i vincoli hard dichiarati.',
      'Non equivale a una prescrizione clinica né deduce automaticamente la fatica utente.',
    ],
  },
});

const ORDERED_CONDITIONING_PROFILES: readonly ConditioningProfileRuleSet[] =
  Object.freeze(
    CONDITIONING_PROFILE_IDS.map(id => CONDITIONING_PROFILE_REGISTRY[id])
  );

export function listConditioningProfiles(): readonly ConditioningProfileRuleSet[] {
  return ORDERED_CONDITIONING_PROFILES;
}

export function getConditioningProfile(
  profileId: unknown
): ConditioningProfileRuleSet | null {
  if (typeof profileId !== 'string' || !VALID_PROFILE_ID_SET.has(profileId)) {
    return null;
  }
  return CONDITIONING_PROFILE_REGISTRY[profileId as ConditioningProfileId];
}

export function normalizeMetconIntensity(
  rawIntensity: unknown
): MetconEngineResolution<MetconIntensityResolution> {
  if (rawIntensity === undefined || rawIntensity === null) {
    const value: MetconIntensityResolution = deepFreeze({
      intensity: null,
      source: 'unspecified',
      legacyInput: null,
      diagnostics: [
        {
          code: 'intensity_unspecified',
          severity: 'info',
          field: 'intensity',
          message:
            'Intensità target non specificata: nessun valore implicito inventato.',
        },
      ],
    });
    return { ok: true, value, diagnostics: value.diagnostics };
  }

  if (typeof rawIntensity !== 'string') {
    const diagnostics: readonly MetconEngineDiagnostic[] = deepFreeze([
      {
        code: 'invalid_intensity',
        severity: 'error',
        field: 'intensity',
        message: 'Valore intensità non valido: attesa stringa canonica o legacy supportata.',
      },
    ]);
    return { ok: false, value: null, diagnostics };
  }

  if (VALID_CANONICAL_INTENSITY_SET.has(rawIntensity)) {
    const value: MetconIntensityResolution = deepFreeze({
      intensity: rawIntensity as MetconIntensityLevel,
      source: 'explicit_canonical',
      legacyInput: null,
      diagnostics: [],
    });
    return { ok: true, value, diagnostics: value.diagnostics };
  }

  if (rawIntensity in LEGACY_METCON_INTENSITY_MAP) {
    const legacyInput = rawIntensity as LegacyMetconIntensityInput;
    const mapped = LEGACY_METCON_INTENSITY_MAP[legacyInput];
    const diagnostics: readonly MetconEngineDiagnostic[] = deepFreeze([
      {
        code: 'legacy_intensity_mapped',
        severity: 'info',
        field: 'intensity',
        message: `Valore intensità legacy "${legacyInput}" normalizzato in "${mapped}".`,
      },
    ]);
    const value: MetconIntensityResolution = deepFreeze({
      intensity: mapped,
      source: 'legacy_mapped',
      legacyInput,
      diagnostics,
    });
    return { ok: true, value, diagnostics };
  }

  const diagnostics: readonly MetconEngineDiagnostic[] = deepFreeze([
    {
      code: 'invalid_intensity',
      severity: 'error',
      field: 'intensity',
      message: `Valore intensità non riconosciuto: "${rawIntensity}". Valori ammessi: controlled, challenging, peak (legacy: moderate, high, beast).`,
    },
  ]);
  return { ok: false, value: null, diagnostics };
}

export function resolveConditioningProfileSelection(params: {
  mode: MetconContextMode;
  profileId?: unknown;
}): MetconEngineResolution<MetconProfileResolution> {
  const { mode, profileId } = params;

  if (!VALID_MODES.has(mode)) {
    const diagnostics: readonly MetconEngineDiagnostic[] = deepFreeze([
      {
        code: 'invalid_mode',
        severity: 'error',
        field: 'mode',
        message: `Modalità non valida: "${String(mode)}".`,
      },
    ]);
    return { ok: false, value: null, diagnostics };
  }

  if (profileId === undefined || profileId === null) {
    if (mode === 'standalone') {
      const profile =
        CONDITIONING_PROFILE_REGISTRY[DEFAULT_STANDALONE_CONDITIONING_PROFILE_ID];
      const diagnostics: readonly MetconEngineDiagnostic[] = deepFreeze([
        {
          code: 'standalone_default_profile_applied',
          severity: 'info',
          field: 'profileId',
          message: `Nessun profilo specificato in modalità standalone: applicato profilo predefinito "${profile.id}".`,
        },
      ]);
      const value: MetconProfileResolution = deepFreeze({
        selectedProfileId: profile.id,
        profile,
        source: 'standalone_default',
        suggestedProfileId: null,
        diagnostics,
      });
      return { ok: true, value, diagnostics };
    }

    const diagnostics: readonly MetconEngineDiagnostic[] = deepFreeze([
      {
        code: 'profile_unspecified_contextual',
        severity: 'info',
        field: 'profileId',
        message: `Nessun profilo specificato in modalità "${mode}": nessuna inferenza automatica eseguita.`,
      },
    ]);
    const value: MetconProfileResolution = deepFreeze({
      selectedProfileId: null,
      profile: null,
      source: 'unspecified',
      suggestedProfileId: null,
      diagnostics,
    });
    return { ok: true, value, diagnostics };
  }

  const profile = getConditioningProfile(profileId);
  if (!profile) {
    const diagnostics: readonly MetconEngineDiagnostic[] = deepFreeze([
      {
        code: 'invalid_profile_id',
        severity: 'error',
        field: 'profileId',
        message: `Profilo di condizionamento non riconosciuto: "${String(profileId)}".`,
      },
    ]);
    return { ok: false, value: null, diagnostics };
  }

  const value: MetconProfileResolution = deepFreeze({
    selectedProfileId: profile.id,
    profile,
    source: 'explicit_user',
    suggestedProfileId: null,
    diagnostics: [],
  });
  return { ok: true, value, diagnostics: value.diagnostics };
}

export function normalizeMetconGenerationRequest(
  rawRequest: MetconGenerationRequest | unknown
): MetconEngineResolution<NormalizedMetconGenerationRequest> {
  if (!isPlainObject(rawRequest)) {
    const diagnostics: readonly MetconEngineDiagnostic[] = deepFreeze([
      {
        code: 'invalid_request_object',
        severity: 'error',
        message: 'Richiesta di generazione METCON non valida: atteso oggetto.',
      },
    ]);
    return { ok: false, value: null, diagnostics };
  }

  const req = rawRequest as Record<string, unknown>;
  const diagnostics: MetconEngineDiagnostic[] = [];

  // Mode
  let mode: MetconContextMode = 'standalone';
  if (req.mode !== undefined) {
    if (typeof req.mode !== 'string' || !VALID_MODES.has(req.mode as MetconContextMode)) {
      diagnostics.push({
        code: 'invalid_mode',
        severity: 'error',
        field: 'mode',
        message: `Modalità non valida: "${String(req.mode)}". Valori ammessi: standalone, executed, planned.`,
      });
    } else {
      mode = req.mode as MetconContextMode;
    }
  }

  // Profile (depends on valid mode)
  let profileResolution: MetconProfileResolution | null = null;
  if (!diagnostics.some(d => d.code === 'invalid_mode')) {
    const pRes = resolveConditioningProfileSelection({
      mode,
      profileId: req.profileId,
    });
    diagnostics.push(...pRes.diagnostics);
    if (pRes.ok) {
      profileResolution = pRes.value;
    }
  }

  // Intensity (strict: never infer, never silently fallback on unknown)
  let intensityResolution: MetconIntensityResolution | null = null;
  const iRes = normalizeMetconIntensity(req.intensity);
  diagnostics.push(...iRes.diagnostics);
  if (iRes.ok) {
    intensityResolution = iRes.value;
  }

  // User technical level (decoupled from intensity & profile)
  let userLevel: TechnicalComplexityLevel = DEFAULT_METCON_USER_LEVEL;
  let userLevelSource: NormalizedMetconGenerationRequest['userLevelSource'] =
    'default_intermediate';
  if (req.userLevel === undefined) {
    diagnostics.push({
      code: 'default_user_level_applied',
      severity: 'info',
      field: 'userLevel',
      message: `Livello tecnico non specificato: applicato default esplicito "${DEFAULT_METCON_USER_LEVEL}".`,
    });
  } else if (
    typeof req.userLevel !== 'string' ||
    !VALID_TECHNICAL_LEVEL_SET.has(req.userLevel)
  ) {
    diagnostics.push({
      code: 'invalid_user_level',
      severity: 'error',
      field: 'userLevel',
      message: `Livello tecnico non valido: "${String(req.userLevel)}". Valori ammessi: beginner, intermediate, advanced.`,
    });
  } else {
    userLevel = req.userLevel as TechnicalComplexityLevel;
    userLevelSource = 'explicit';
  }

  // Format (explicit choice is never overridden by profile; legacy VALID_FORMAT_SET stays untouched)
  let preferredFormat: MetconProtocolType | 'random' | null = null;
  if (req.preferredFormat !== undefined) {
    if (
      typeof req.preferredFormat !== 'string' ||
      (req.preferredFormat !== 'random' &&
        !VALID_FORMAT_SET.has(req.preferredFormat) &&
        !VALID_REQUEST_FORMAT_SET.has(req.preferredFormat))
    ) {
      diagnostics.push({
        code: 'invalid_format',
        severity: 'error',
        field: 'preferredFormat',
        message: `Formato richiesto non valido: "${String(req.preferredFormat)}".`,
      });
    } else {
      preferredFormat = req.preferredFormat as MetconProtocolType | 'random';
    }
  }

  // Duration
  let durationMin: number | null = null;
  if (req.durationMin !== undefined) {
    if (
      typeof req.durationMin !== 'number' ||
      !Number.isFinite(req.durationMin) ||
      req.durationMin <= 0
    ) {
      diagnostics.push({
        code: 'invalid_duration_min',
        severity: 'error',
        field: 'durationMin',
        message: `Durata richiesta non valida: atteso numero finito > 0, ricevuto "${String(req.durationMin)}".`,
      });
    } else {
      durationMin = req.durationMin;
    }
  }

  // Functional count (0..6 for explicit 'interval'; legacy formats preserve minimum 2 -> 2..6).
  // `undefined` maps to `null` (adaptive/unspecified) and is kept strictly distinct from explicit `0`.
  const isIntervalRequest = preferredFormat === 'interval';
  const minFunctionalCount = isIntervalRequest ? 0 : 2;
  let functionalCount: MetconMovementCountValue | null = null;
  if (req.functionalCount !== undefined) {
    const rawCount = req.functionalCount;
    if (!isValidMovementCountValue(rawCount)) {
      diagnostics.push({
        code: 'invalid_movement_count',
        severity: 'error',
        field: 'functionalCount',
        message: isIntervalRequest
          ? `Numero movimenti funzionali non valido per INTERVAL: atteso intero da 0 a ${METCON_MAX_TOTAL_MOVEMENTS}, ricevuto "${String(rawCount)}".`
          : `Numero movimenti funzionali non valido: atteso intero da 2 a ${METCON_MAX_TOTAL_MOVEMENTS}, ricevuto "${String(rawCount)}".`,
      });
    } else {
      const normalizedCount: MetconMovementCountValue =
        rawCount === 0 ? 0 : rawCount;
      if (normalizedCount >= minFunctionalCount) {
        functionalCount = normalizedCount;
      } else {
        diagnostics.push({
          code: 'invalid_movement_count',
          severity: 'error',
          field: 'functionalCount',
          message: `Numero movimenti funzionali non valido: atteso intero da 2 a ${METCON_MAX_TOTAL_MOVEMENTS}, ricevuto "${String(rawCount)}".`,
        });
      }
    }
  }

  // Cardio count (0..6 integer; never defaults implicitly to 1; `undefined` -> `null` adaptive).
  let cardioCount: MetconMovementCountValue | null = null;
  if (req.cardioCount !== undefined) {
    const rawCardioCount = req.cardioCount;
    if (!isValidMovementCountValue(rawCardioCount)) {
      diagnostics.push({
        code: 'invalid_movement_count',
        severity: 'error',
        field: 'cardioCount',
        message: `Numero movimenti cardio non valido: atteso intero da 0 a ${METCON_MAX_TOTAL_MOVEMENTS}, ricevuto "${String(rawCardioCount)}".`,
      });
    } else {
      cardioCount = rawCardioCount === 0 ? 0 : rawCardioCount;
    }
  }

  // Combined ceiling check when both components are explicit, or reserve minimum functional slots
  // when `functionalCount` is adaptive (`undefined` -> `null`) on non-INTERVAL formats (MCP-1-R1).
  if (
    functionalCount !== null &&
    cardioCount !== null &&
    functionalCount + cardioCount > METCON_MAX_TOTAL_MOVEMENTS
  ) {
    const total = functionalCount + cardioCount;
    diagnostics.push({
      code: 'invalid_movement_count',
      severity: 'error',
      field: 'cardioCount',
      message: `Cardinalità totale non valida: functionalCount (${functionalCount}) + cardioCount (${cardioCount}) = ${total} supera il limite massimo di ${METCON_MAX_TOTAL_MOVEMENTS} movimenti distinti.`,
    });
  } else if (
    !isIntervalRequest &&
    req.functionalCount === undefined &&
    cardioCount !== null &&
    minFunctionalCount + cardioCount > METCON_MAX_TOTAL_MOVEMENTS
  ) {
    const maxCardioAllowed = METCON_MAX_TOTAL_MOVEMENTS - minFunctionalCount;
    diagnostics.push({
      code: 'invalid_movement_count',
      severity: 'error',
      field: 'cardioCount',
      message: `Cardinalità non valida: con functionalCount adattivo e formato non-INTERVAL (minimo ${minFunctionalCount} movimenti funzionali, tetto totale ${METCON_MAX_TOTAL_MOVEMENTS}), cardioCount non può superare ${maxCardioAllowed} (ricevuto: ${cardioCount}).`,
    });
  }

  // EMOM mode
  let emomMode: MetconEmomMode | null = null;
  if (req.emomMode !== undefined) {
    if (
      typeof req.emomMode !== 'string' ||
      !VALID_METCON_EMOM_MODES.has(req.emomMode as MetconEmomMode)
    ) {
      diagnostics.push({
        code: 'invalid_emom_mode',
        severity: 'error',
        field: 'emomMode',
        message: `Modalità EMOM non valida: "${String(req.emomMode)}".`,
      });
    } else {
      emomMode = req.emomMode as MetconEmomMode;
    }
  }

  // EMOM interval
  let emomIntervalSec: number | null = null;
  if (req.emomIntervalSec !== undefined) {
    if (
      typeof req.emomIntervalSec !== 'number' ||
      !Number.isFinite(req.emomIntervalSec) ||
      req.emomIntervalSec <= 0
    ) {
      diagnostics.push({
        code: 'invalid_emom_interval_sec',
        severity: 'error',
        field: 'emomIntervalSec',
        message: `Intervallo EMOM non valido: atteso numero finito > 0, ricevuto "${String(req.emomIntervalSec)}".`,
      });
    } else {
      emomIntervalSec = req.emomIntervalSec;
    }
  }

  // Seed: preserve explicit valid seeds without calling generateAutoSeed() inside normalization
  // so request normalization remains 100% pure & deterministic.
  let seed: string | null = null;
  let seedOrigin: NormalizedMetconGenerationRequest['seedOrigin'] = 'unspecified';
  if (req.seed !== undefined) {
    const seedRes = normalizeGeneratorSeed(req.seed as string | number);
    if (!seedRes.ok) {
      diagnostics.push({
        code: 'invalid_seed',
        severity: 'error',
        field: 'seed',
        message: seedRes.error,
      });
    } else {
      seed = seedRes.seed;
      seedOrigin = seedRes.isAutoGenerated ? 'auto' : 'explicit';
    }
  }

  // Boolean flags
  let allowConditional = false;
  if (req.allowConditional !== undefined) {
    if (typeof req.allowConditional !== 'boolean') {
      diagnostics.push({
        code: 'invalid_allow_conditional',
        severity: 'error',
        field: 'allowConditional',
        message: 'Campo "allowConditional" non valido: atteso booleano.',
      });
    } else {
      allowConditional = req.allowConditional;
    }
  }

  let bodyweightOnly = false;
  if (req.bodyweightOnly !== undefined) {
    if (typeof req.bodyweightOnly !== 'boolean') {
      diagnostics.push({
        code: 'invalid_bodyweight_only',
        severity: 'error',
        field: 'bodyweightOnly',
        message: 'Campo "bodyweightOnly" non valido: atteso booleano.',
      });
    } else {
      bodyweightOnly = req.bodyweightOnly;
    }
  }

  let excludeHighImpactPostFatigue = false;
  if (req.excludeHighImpactPostFatigue !== undefined) {
    if (typeof req.excludeHighImpactPostFatigue !== 'boolean') {
      diagnostics.push({
        code: 'invalid_exclude_high_impact',
        severity: 'error',
        field: 'excludeHighImpactPostFatigue',
        message: 'Campo "excludeHighImpactPostFatigue" non valido: atteso booleano.',
      });
    } else {
      excludeHighImpactPostFatigue = req.excludeHighImpactPostFatigue;
    }
  }

  // String list fields
  const limitationsRes = normalizeStringList(
    req.declaredLimitations,
    'declaredLimitations',
    'invalid_declared_limitations',
    true
  );
  if (!limitationsRes.ok) {
    diagnostics.push(limitationsRes.diagnostic);
  }

  const redundancyRes = normalizeStringList(
    req.excludedRedundancyGroups,
    'excludedRedundancyGroups',
    'invalid_excluded_redundancy_groups',
    true
  );
  if (!redundancyRes.ok) {
    diagnostics.push(redundancyRes.diagnostic);
  }

  const hasErrors = diagnostics.some(d => d.severity === 'error');
  const frozenDiagnostics = deepFreeze(diagnostics);
  if (hasErrors || !profileResolution || !intensityResolution || !limitationsRes.ok || !redundancyRes.ok) {
    return {
      ok: false,
      value: null,
      diagnostics: frozenDiagnostics,
    };
  }

  const normalized: NormalizedMetconGenerationRequest = deepFreeze({
    mode,
    profileId: profileResolution.selectedProfileId,
    profileSource: profileResolution.source,
    suggestedProfileId: profileResolution.suggestedProfileId,
    intensity: intensityResolution.intensity,
    intensitySource: intensityResolution.source,
    legacyIntensityInput: intensityResolution.legacyInput,
    userLevel,
    userLevelSource,
    preferredFormat,
    durationMin,
    functionalCount,
    cardioCount,
    emomMode,
    emomIntervalSec,
    seed,
    seedOrigin,
    inventory: cloneInventorySnapshot(req.inventory),
    allowConditional,
    bodyweightOnly,
    excludeHighImpactPostFatigue,
    declaredLimitations: limitationsRes.value,
    excludedRedundancyGroups: redundancyRes.value,
    diagnostics: frozenDiagnostics,
  });

  return {
    ok: true,
    value: normalized,
    diagnostics: frozenDiagnostics,
  };
}

/**
 * Canonical declaration confirming that athletic/work capacity is missing
 * and never inferred from `userLevel`, bodyweight, or strength logs (M.PS-1 D1).
 */
export const MISSING_ATHLETIC_CAPACITY_DECLARATION: MetconMissingAthleticCapacityDeclaration =
  deepFreeze({
    status: 'missing',
    inferredFromUserLevel: false,
    inferredFromBodyweightOrStrengthLogs: false,
    fallbackBaseline: 'conservative_neutral',
  });

/**
 * Canonical role map across the conditioning dimensions (M.PS-1 D1).
 */
export const METCON_PRESCRIPTION_DIMENSION_CONTRACT: MetconPrescriptionDimensionContract =
  deepFreeze({
    userLevelRole: 'technical_complexity_gate_and_execution_guardrail',
    profileRole: 'conditioning_stimulus_intent',
    intensityRole: 'operational_effort_modulation',
    athleticCapacity: MISSING_ATHLETIC_CAPACITY_DECLARATION,
  });

/**
 * Resolves `MetconEffectiveIntensityState` from an intensity resolution or level
 * while keeping `intensity === null` explicitly distinct from `'challenging'` (M.PS-1 D1).
 */
export function resolveEffectiveIntensityState(
  input:
    | Pick<MetconIntensityResolution, 'intensity' | 'source'>
    | MetconIntensityLevel
    | null
    | undefined
): MetconEffectiveIntensityState {
  if (input === null || input === undefined) {
    return deepFreeze({
      status: 'unspecified',
      level: null,
      source: 'unspecified',
      operationalBaseline: 'neutral_unspecified_baseline',
      baselineKind: 'neutral_unspecified_baseline',
    });
  }

  if (typeof input === 'string') {
    return deepFreeze({
      status: 'specified',
      level: input,
      source: 'explicit_canonical',
      baselineKind: 'explicit',
    });
  }

  if (input.intensity === null) {
    return deepFreeze({
      status: 'unspecified',
      level: null,
      source: 'unspecified',
      operationalBaseline: 'neutral_unspecified_baseline',
      baselineKind: 'neutral_unspecified_baseline',
    });
  }

  return deepFreeze({
    status: 'specified',
    level: input.intensity,
    source: input.source === 'legacy_mapped' ? 'legacy_mapped' : 'explicit_canonical',
    baselineKind: 'explicit',
  });
}

