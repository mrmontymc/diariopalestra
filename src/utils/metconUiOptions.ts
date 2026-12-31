import type {
  ConditioningProfileId,
  ConditioningProfileWorkRestCharacter,
  ContinuousTemporalFeasibilityReport,
  EmomTemporalFeasibilityReport,
  MetconEngineSupportedProfileFormat,
  MetconIntensityLevel,
  MetconProfileSource,
  MetconProtocolFamily,
  MetconProtocolProfileCoherenceReport,
  MetconProtocolWorkRestCompatibility,
  MetconTemporalFeasibilityReport,
  MetconTemporalFeasibilityStatus
} from '../types/metconEngine';
import type {
  MetconEmomMode,
  MetconPrescriptionUnit,
  MetconProtocolType,
  TechnicalComplexityLevel
} from '../types/workout';
import type {
  GeneratedMetcon,
  MetconFallbackDiagnostics,
  MetconFallbackLevelId,
  MetconSupportedGeneratorFormat
} from './metconGenerator';
import { DEFAULT_METCON_USER_LEVEL } from './metconHardFilter';
import {
  DEFAULT_STANDALONE_CONDITIONING_PROFILE_ID,
  getConditioningProfile
} from './metconProfiles';

export type MetconUiModeContext = 'standalone' | 'planned' | 'executed';

export type MetconUiDiagnosticTone = 'positive' | 'neutral' | 'warning' | 'error';

export type MetconUiDiagnosticDisplayTier = 'primary' | 'secondary' | 'detail';

export type MetconGenerationOutcomeStatus = GeneratedMetcon['status'];

export interface MetconGenerationUiOptions {
  profileId: ConditioningProfileId | undefined;
  intensity: MetconIntensityLevel | undefined;
  userLevel: TechnicalComplexityLevel;
}

export const METCON_STALE_OPTIONS_MESSAGE =
  'La proposta visualizzata è stata generata con impostazioni precedenti.' as const;

export type MetconDurationFilter = number | 'random';
export type MetconFunctionalCountFilter = 2 | 3 | 'random';
export type MetconTypeFilter = MetconSupportedGeneratorFormat | 'random';

export interface MetconGenerationOptionsSnapshotInput {
  readonly profileId?: ConditioningProfileId | undefined;
  readonly intensity?: MetconIntensityLevel | undefined;
  readonly userLevel: TechnicalComplexityLevel;
  readonly durationFilter?: MetconDurationFilter | undefined;
  readonly functionalCountFilter?: MetconFunctionalCountFilter | undefined;
  readonly typeFilter?: MetconTypeFilter | undefined;
  readonly bodyweightOnlyFilter?: boolean | undefined;
}

export interface MetconGenerationOptionsSnapshot {
  readonly profileId: ConditioningProfileId | undefined;
  readonly intensity: MetconIntensityLevel | undefined;
  readonly userLevel: TechnicalComplexityLevel;
  readonly durationFilter: MetconDurationFilter | undefined;
  readonly functionalCountFilter: MetconFunctionalCountFilter | undefined;
  readonly typeFilter: MetconTypeFilter | undefined;
  readonly bodyweightOnlyFilter: boolean | undefined;
}

export interface MetconUiGenerationOutcome {
  readonly status: MetconGenerationOutcomeStatus;
  readonly isComplete: boolean;
  readonly label: string;
}

export interface MetconUiEngineCapabilityLimit {
  readonly code: 'missing_work_rest_interval_protocol' | 'generic_engine_limit';
  readonly title: string;
  readonly message: string;
  readonly sourceText: string;
}

export interface MetconUiProtocolCoherence {
  readonly profileId: ConditioningProfileId;
  readonly profileLabel: string;
  readonly selectedFormat: MetconProtocolType;
  readonly selectedFormatLabel: string;
  readonly protocolFamily: MetconProtocolFamily;
  readonly protocolFamilyLabel: string;
  readonly workRestCharacter: ConditioningProfileWorkRestCharacter;
  readonly workRestCharacterLabel: string;
  readonly compatibility: MetconProtocolWorkRestCompatibility;
  readonly badgeLabel: string;
  readonly summary: string;
  readonly sourceSummary: string;
  readonly tone: MetconUiDiagnosticTone;
  readonly displayTier: MetconUiDiagnosticDisplayTier;
  readonly satisfiesWorkRestCharacter: boolean;
  readonly isPreferredSupportedFormat: boolean;
  readonly excludedUnsupportedPreferredFormats: readonly MetconEngineSupportedProfileFormat[];
  readonly engineCapabilityLimit: MetconUiEngineCapabilityLimit | null;
  readonly rationale: readonly string[];
}

export interface MetconUiEmomMovementTiming {
  readonly index: number;
  readonly variantId: string;
  readonly name: string;
  readonly prescriptionUnit: MetconPrescriptionUnit | null;
  readonly intervalSec: number;
  readonly availableWorkWindowSec: number;
  readonly occupiedWorkSec: number | null;
  readonly residualRestSec: number | null;
  readonly isWithinWindow: boolean | null;
  readonly exceededBySec: number | null;
  readonly evaluability: 'evaluable' | 'not_evaluable';
  readonly note: string;
}

export type MetconUiTemporalSemanticState =
  | 'hard_violation'
  | 'certified_window'
  | 'partial'
  | 'not_evaluated';

interface MetconUiTemporalFeasibilityBase {
  readonly protocolType: 'emom' | 'amrap' | 'for_time';
  readonly status: MetconTemporalFeasibilityStatus;
  readonly hasHardViolations: boolean;
  readonly isCertifiedFeasible: boolean;
  readonly semanticState: MetconUiTemporalSemanticState;
  readonly tone: MetconUiDiagnosticTone;
  readonly displayTier: MetconUiDiagnosticDisplayTier;
  readonly badgeLabel: string;
  readonly summary: string;
  readonly temporalViolations: readonly string[];
  readonly missingData: readonly string[];
  readonly rationale: readonly string[];
}

export interface MetconUiEmomTemporalFeasibility
  extends MetconUiTemporalFeasibilityBase {
  readonly protocolType: 'emom';
  readonly emomMode: MetconEmomMode | null;
  readonly isModeLegacyFallback: boolean | null;
  readonly intervalSec: number | null;
  readonly movementsCount: number | null;
  readonly targetRounds: number | null;
  readonly totalIntervals: number | null;
  readonly totalDurationSec: number | null;
  readonly availableWorkWindowSecPerMovement: number | null;
  readonly intervalAvailableWorkWindowSec: number | null;
  readonly intervalOccupiedWorkSec: number | null;
  readonly intervalResidualRestSec: number | null;
  readonly knownOccupiedWorkSecSum: number | null;
  readonly evaluableMovementsCount: number;
  readonly notEvaluableMovementsCount: number;
  readonly movements: readonly MetconUiEmomMovementTiming[];
  readonly verifiedMovements: readonly string[];
  readonly missingTimeMovements: readonly string[];
}

export interface MetconUiContinuousTemporalFeasibility
  extends MetconUiTemporalFeasibilityBase {
  readonly protocolType: 'amrap' | 'for_time';
  readonly durationMin: number | null;
  readonly timeCapSec: number | null;
  readonly targetRounds: number | null;
}

export type MetconUiTemporalFeasibility =
  | MetconUiEmomTemporalFeasibility
  | MetconUiContinuousTemporalFeasibility;

export interface MetconUiFallbackInfo {
  readonly appliedLevel: MetconFallbackLevelId;
  readonly hasFallbackApplied: boolean;
  readonly countReduced: boolean;
  readonly conditionalAdmittedByFallback: boolean;
  readonly hardConstraintsPreserved: boolean;
  readonly exhaustedAllPermittedLevels: boolean;
  readonly summary: string | null;
}

export interface MetconUiDiagnosticsState {
  profileId: ConditioningProfileId | null;
  profileSource?: MetconProfileSource;
  filteredUnsupportedProfileFormats: readonly MetconEngineSupportedProfileFormat[];
  generationOutcome: MetconUiGenerationOutcome;
  protocolCoherence: MetconUiProtocolCoherence | null;
  temporalFeasibility: MetconUiTemporalFeasibility | null;
  engineCapabilityLimit: MetconUiEngineCapabilityLimit | null;
  fallbackInfo: MetconUiFallbackInfo | null;
  additionalNotes: readonly string[];
}

export interface MetconProfileSourcePresentation {
  badgeLabel: string;
  message: string;
  tone: 'explicit' | 'default' | 'unspecified';
}

export const METCON_INTENSITY_OPTIONS: readonly {
  value: MetconIntensityLevel | '';
  label: string;
}[] = [
  { value: '', label: 'Non specificato' },
  { value: 'controlled', label: 'Moderata (controllata)' },
  { value: 'challenging', label: 'Impegnativa' },
  { value: 'peak', label: 'Massima (picco)' }
];

export const METCON_USER_LEVEL_OPTIONS: readonly {
  value: TechnicalComplexityLevel;
  label: string;
}[] = [
  { value: 'beginner', label: 'Principiante' },
  { value: 'intermediate', label: 'Intermedio' },
  { value: 'advanced', label: 'Avanzato' }
];

const METCON_FORMAT_HUMAN_LABELS: Readonly<Record<MetconProtocolType, string>> = {
  amrap: 'AMRAP',
  for_time: 'For Time',
  emom: 'EMOM',
  rounds_cap: 'Giri a tempo',
  tabata: 'Tabata',
  free: 'Libero',
  interval: 'Intervalli'
};

const UNSUPPORTED_FORMAT_HUMAN_LABELS: Readonly<
  Record<MetconEngineSupportedProfileFormat, string>
> = {
  amrap: 'AMRAP',
  for_time: 'For Time',
  emom: 'EMOM',
  rounds_cap: 'Giri a tempo',
  tabata: 'Tabata'
};

const WORK_REST_CHARACTER_LABELS: Readonly<
  Record<ConditioningProfileWorkRestCharacter, string>
> = {
  continuous_sustainable: 'Continuo sostenibile',
  high_density_minimal_rest: 'Alta densità, recupero minimo',
  volume_controlled_transitions: 'Volume controllato con transizioni',
  short_burst_high_rest: 'Sforzi brevi, recupero ampio',
  controlled_low_impact_steady: 'Basso impatto controllato e costante'
};

const PROTOCOL_FAMILY_LABELS: Readonly<Record<MetconProtocolFamily, string>> = {
  continuous: 'Continuo',
  structured_interval: 'A intervalli strutturati'
};

const GENERATION_OUTCOME_LABELS: Readonly<Record<MetconGenerationOutcomeStatus, string>> = {
  complete: 'Proposta generata',
  inventory_unspecified: 'Inventario non specificato',
  inventory_invalid: 'Inventario non valido',
  inventory_conflicting: 'Inventario in conflitto',
  insufficient_candidates: 'Candidati insufficienti',
  missing_cardio: 'Cardio non disponibile',
  invalid_options: 'Opzioni non valide'
};

const COMPATIBILITY_META: Readonly<
  Record<
    MetconProtocolWorkRestCompatibility,
    {
      readonly badgeLabel: string;
      readonly tone: MetconUiDiagnosticTone;
      readonly displayTier: MetconUiDiagnosticDisplayTier;
    }
  >
> = {
  aligned: {
    badgeLabel: 'Coerente con il profilo',
    tone: 'positive',
    displayTier: 'detail'
  },
  soft_mismatch: {
    badgeLabel: 'Coerenza parziale',
    tone: 'warning',
    displayTier: 'secondary'
  },
  partial_approximation: {
    badgeLabel: 'Approssimazione del profilo',
    tone: 'warning',
    displayTier: 'secondary'
  },
  incompatible: {
    badgeLabel: 'Formato incompatibile con lo stimolo',
    tone: 'error',
    displayTier: 'primary'
  }
};

function toNullableNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function toStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string');
}

function getProfileHumanLabel(profileId: ConditioningProfileId): string {
  return getConditioningProfile(profileId)?.label ?? profileId;
}

export function formatMetconFormatLabel(format: MetconProtocolType): string {
  return METCON_FORMAT_HUMAN_LABELS[format] ?? format;
}

export function formatWorkRestCharacterLabel(
  character: ConditioningProfileWorkRestCharacter
): string {
  return WORK_REST_CHARACTER_LABELS[character] ?? character;
}

export function formatProtocolFamilyLabel(family: MetconProtocolFamily): string {
  return PROTOCOL_FAMILY_LABELS[family] ?? family;
}

export function formatGenerationOutcome(
  status: MetconGenerationOutcomeStatus
): MetconUiGenerationOutcome {
  return {
    status,
    isComplete: status === 'complete',
    label: GENERATION_OUTCOME_LABELS[status] ?? 'Esito generazione'
  };
}

function formatProtocolCoherenceSummary(
  report: MetconProtocolProfileCoherenceReport,
  profileLabel: string,
  formatLabel: string
): string {
  const { workRestCharacter, selectedFormat, compatibility } = report;

  if (compatibility === 'aligned') {
    if (workRestCharacter === 'continuous_sustainable' && selectedFormat === 'amrap') {
      return 'Il formato AMRAP supporta lavoro continuo e ritmo sostenibile.';
    }
    if (workRestCharacter === 'continuous_sustainable' && selectedFormat === 'emom') {
      return 'Il formato EMOM consente una cadenza regolare e sostenibile tra gli intervalli.';
    }
    if (
      workRestCharacter === 'high_density_minimal_rest' &&
      (selectedFormat === 'for_time' || selectedFormat === 'amrap')
    ) {
      return `Il formato ${formatLabel} sostiene lavoro denso e continuo con pause ridotte.`;
    }
    if (workRestCharacter === 'volume_controlled_transitions' && selectedFormat === 'emom') {
      return 'Il formato EMOM struttura transizioni ordinate e controllo del volume per intervallo.';
    }
    if (
      workRestCharacter === 'controlled_low_impact_steady' &&
      (selectedFormat === 'emom' || selectedFormat === 'amrap')
    ) {
      return `Il formato ${formatLabel} permette una gestione regolare e controllata a basso impatto.`;
    }
    return `Il formato ${formatLabel} è coerente con lo stimolo del profilo ${profileLabel}.`;
  }

  if (compatibility === 'soft_mismatch') {
    if (workRestCharacter === 'continuous_sustainable' && selectedFormat === 'for_time') {
      return 'For Time orienta al completamento rapido rispetto al ritmo continuo e sostenibile richiesto dal profilo.';
    }
    if (workRestCharacter === 'high_density_minimal_rest' && selectedFormat === 'emom') {
      return 'EMOM introduce intervalli fissi che possono inserire recuperi non previsti rispetto al target di alta densità continua.';
    }
    if (
      workRestCharacter === 'volume_controlled_transitions' &&
      (selectedFormat === 'amrap' || selectedFormat === 'for_time')
    ) {
      return `Il formato continuo ${formatLabel} non scandisce transizioni o pause strutturate.`;
    }
    if (workRestCharacter === 'controlled_low_impact_steady' && selectedFormat === 'for_time') {
      return 'For Time introduce pressione temporale al completamento, meno allineata a un ritmo costante e controllato.';
    }
    return `Il formato ${formatLabel} si discosta parzialmente dallo stimolo del profilo ${profileLabel}.`;
  }

  if (compatibility === 'partial_approximation') {
    if (workRestCharacter === 'short_burst_high_rest' && selectedFormat === 'emom') {
      return 'EMOM offre intervalli strutturati come approssimazione, ma non garantisce recuperi ampi né sostituisce un protocollo dedicato a sforzi brevi.';
    }
    return `Il formato ${formatLabel} è solo un’approssimazione parziale del profilo ${profileLabel}.`;
  }

  if (workRestCharacter === 'short_burst_high_rest') {
    return `Incompatibilità strutturale: il profilo ${profileLabel} richiede sforzi brevi con recuperi ampi, mentre il formato continuo ${formatLabel} non prevede pause strutturate.`;
  }
  return `Il formato ${formatLabel} non è compatibile con lo stimolo del profilo ${profileLabel}.`;
}

function mapEngineCapabilityLimit(
  sourceLimit: string | null | undefined,
  workRestCharacter: ConditioningProfileWorkRestCharacter,
  selectedFormat: MetconProtocolType
): MetconUiEngineCapabilityLimit | null {
  if (typeof sourceLimit !== 'string') {
    return null;
  }
  const trimmed = sourceLimit.trim();
  if (trimmed.length === 0) {
    return null;
  }

  if (workRestCharacter === 'short_burst_high_rest') {
    const message =
      selectedFormat === 'emom'
        ? 'Il generatore non dispone ancora di un protocollo dedicato a sforzi brevi con recuperi ampi. EMOM è l’unica alternativa a intervalli disponibile, ma non garantisce recuperi ampi.'
        : 'Il generatore non dispone ancora di un protocollo dedicato a sforzi brevi con recuperi ampi: un formato continuo non riproduce questo stimolo.';
    return {
      code: 'missing_work_rest_interval_protocol',
      title: 'Limite del generatore',
      message,
      sourceText: trimmed
    };
  }

  return {
    code: 'generic_engine_limit',
    title: 'Limite del generatore',
    message: trimmed,
    sourceText: trimmed
  };
}

export function mapProtocolCoherenceToUi(
  report: MetconProtocolProfileCoherenceReport | undefined
): MetconUiProtocolCoherence | null {
  if (!report) {
    return null;
  }

  const profileLabel = getProfileHumanLabel(report.profileId);
  const selectedFormatLabel = formatMetconFormatLabel(report.selectedFormat);
  const protocolFamilyLabel = formatProtocolFamilyLabel(report.protocolFamily);
  const workRestCharacterLabel = formatWorkRestCharacterLabel(report.workRestCharacter);
  const compatibilityMeta = COMPATIBILITY_META[report.compatibility];
  const sourceSummary = typeof report.summary === 'string' ? report.summary.trim() : '';
  const engineCapabilityLimit = mapEngineCapabilityLimit(
    report.engineCapabilityLimit,
    report.workRestCharacter,
    report.selectedFormat
  );

  const rawRationale = toStringArray(report.rationale);
  const rationale: string[] = [];
  const seen = new Set<string>();
  for (const entry of rawRationale) {
    const trimmed = entry.trim();
    if (trimmed.length === 0 || trimmed === sourceSummary || seen.has(trimmed)) {
      continue;
    }
    seen.add(trimmed);
    rationale.push(trimmed);
  }

  return {
    profileId: report.profileId,
    profileLabel,
    selectedFormat: report.selectedFormat,
    selectedFormatLabel,
    protocolFamily: report.protocolFamily,
    protocolFamilyLabel,
    workRestCharacter: report.workRestCharacter,
    workRestCharacterLabel,
    compatibility: report.compatibility,
    badgeLabel: compatibilityMeta.badgeLabel,
    summary: formatProtocolCoherenceSummary(report, profileLabel, selectedFormatLabel),
    sourceSummary,
    tone: compatibilityMeta.tone,
    displayTier: compatibilityMeta.displayTier,
    satisfiesWorkRestCharacter: report.satisfiesWorkRestCharacter === true,
    isPreferredSupportedFormat: report.isPreferredSupportedFormat === true,
    excludedUnsupportedPreferredFormats: Array.isArray(
      report.excludedUnsupportedPreferredFormats
    )
      ? [...report.excludedUnsupportedPreferredFormats]
      : [],
    engineCapabilityLimit,
    rationale
  };
}

function buildTemporalSemantics(params: {
  protocolType: 'emom' | 'amrap' | 'for_time';
  status: MetconTemporalFeasibilityStatus;
  hasHardViolations: boolean;
  isCertifiedFeasible: boolean;
  violationsCount: number;
  evaluableMovementsCount: number;
  totalMovementsCount: number | null;
}): {
  readonly semanticState: MetconUiTemporalSemanticState;
  readonly tone: MetconUiDiagnosticTone;
  readonly displayTier: MetconUiDiagnosticDisplayTier;
  readonly badgeLabel: string;
  readonly summary: string;
} {
  const {
    protocolType,
    status,
    hasHardViolations,
    isCertifiedFeasible,
    violationsCount,
    evaluableMovementsCount,
    totalMovementsCount
  } = params;

  if (hasHardViolations) {
    const countText =
      violationsCount === 1
        ? 'Rilevata 1 violazione temporale'
        : violationsCount > 1
        ? `Rilevate ${violationsCount} violazioni temporali`
        : 'Rilevate violazioni temporali';
    return {
      semanticState: 'hard_violation',
      tone: 'error',
      displayTier: 'primary',
      badgeLabel:
        protocolType === 'emom' ? 'Violazione finestra EMOM' : 'Violazione temporale',
      summary:
        protocolType === 'emom'
          ? `${countText} rispetto alla finestra disponibile dell’intervallo EMOM.`
          : `${countText} nel protocollo selezionato.`
    };
  }

  if (status === 'evaluable' && isCertifiedFeasible) {
    return {
      semanticState: 'certified_window',
      tone: 'positive',
      displayTier: 'detail',
      badgeLabel: 'Finestra temporale verificata',
      summary:
        'Tutti i movimenti hanno durata esplicita in secondi entro la finestra dell’intervallo. Non certifica l’adeguatezza fisiologica.'
    };
  }

  if (status === 'evaluable') {
    return {
      semanticState: 'not_evaluated',
      tone: 'neutral',
      displayTier: 'secondary',
      badgeLabel: 'Fattibilità temporale non certificata',
      summary:
        'I tempi dei movimenti sono valutabili, ma la fattibilità temporale non risulta certificata.'
    };
  }

  if (status === 'partially_evaluable') {
    const ratioLabel =
      totalMovementsCount !== null && totalMovementsCount > 0
        ? ` (${evaluableMovementsCount}/${totalMovementsCount} movimenti)`
        : '';
    return {
      semanticState: 'partial',
      tone: 'neutral',
      displayTier: 'secondary',
      badgeLabel: 'Valutazione temporale parziale',
      summary: `Valutazione parziale${ratioLabel}: solo i movimenti con durata esplicita in secondi sono verificabili; gli altri restano non valutabili.`
    };
  }

  if (protocolType === 'emom') {
    return {
      semanticState: 'not_evaluated',
      tone: 'neutral',
      displayTier: 'secondary',
      badgeLabel: 'Tempi EMOM non valutabili',
      summary:
        'Nessun movimento ha una durata esplicita in secondi: lavoro occupato e recupero residuo non sono valutabili.'
    };
  }

  return {
    semanticState: 'not_evaluated',
    tone: 'neutral',
    displayTier: 'detail',
    badgeLabel: 'Tempi per movimento non valutati',
    summary:
      protocolType === 'amrap'
        ? 'Per i formati continui AMRAP la durata indica la finestra di lavoro; i tempi per giro e per movimento non vengono valutati.'
        : 'Per i formati continui For Time il time cap indica solo il limite massimo; il tempo di completamento e i tempi per movimento non vengono valutati.'
  };
}

function mapEmomTemporalFeasibility(
  report: EmomTemporalFeasibilityReport
): MetconUiEmomTemporalFeasibility {
  const movements: MetconUiEmomMovementTiming[] = Array.isArray(report.movements)
    ? report.movements.map(m => ({
        index: m.index,
        variantId: m.variantId,
        name: m.name,
        prescriptionUnit: m.prescriptionUnit ?? null,
        intervalSec: m.intervalSec,
        availableWorkWindowSec: m.availableWorkWindowSec,
        occupiedWorkSec: toNullableNumber(m.occupiedWorkSec),
        residualRestSec: toNullableNumber(m.residualRestSec),
        isWithinWindow: typeof m.isWithinWindow === 'boolean' ? m.isWithinWindow : null,
        exceededBySec: toNullableNumber(m.exceededBySec),
        evaluability: m.evaluability,
        note: typeof m.note === 'string' ? m.note : ''
      }))
    : [];

  const verifiedMovements = toStringArray(report.verifiedMovements);
  const missingTimeMovements = toStringArray(report.missingTimeMovements);
  const temporalViolations = toStringArray(report.temporalViolations);
  const missingData = toStringArray(report.missingData);
  const rationale = toStringArray(report.rationale);

  const evaluableMovementsCount =
    movements.length > 0
      ? movements.filter(m => m.evaluability === 'evaluable').length
      : verifiedMovements.length;
  const notEvaluableMovementsCount =
    movements.length > 0
      ? movements.filter(m => m.evaluability === 'not_evaluable').length
      : missingTimeMovements.length;

  const movementsCount =
    toNullableNumber(report.movementsCount) ??
    (movements.length > 0 ? movements.length : null);
  const hasHardViolations = report.hasHardViolations === true;
  const isCertifiedFeasible = report.isCertifiedFeasible === true;

  const semantics = buildTemporalSemantics({
    protocolType: 'emom',
    status: report.status,
    hasHardViolations,
    isCertifiedFeasible,
    violationsCount: temporalViolations.length,
    evaluableMovementsCount,
    totalMovementsCount: movementsCount
  });

  return {
    protocolType: 'emom',
    status: report.status,
    hasHardViolations,
    isCertifiedFeasible,
    semanticState: semantics.semanticState,
    tone: semantics.tone,
    displayTier: semantics.displayTier,
    badgeLabel: semantics.badgeLabel,
    summary: semantics.summary,
    emomMode: report.emomMode ?? null,
    isModeLegacyFallback:
      typeof report.isModeLegacyFallback === 'boolean' ? report.isModeLegacyFallback : null,
    intervalSec: toNullableNumber(report.intervalSec),
    movementsCount,
    targetRounds: toNullableNumber(report.targetRounds),
    totalIntervals: toNullableNumber(report.totalIntervals),
    totalDurationSec: toNullableNumber(report.totalDurationSec),
    availableWorkWindowSecPerMovement: toNullableNumber(
      report.availableWorkWindowSecPerMovement
    ),
    intervalAvailableWorkWindowSec: toNullableNumber(
      report.intervalAvailableWorkWindowSec
    ),
    intervalOccupiedWorkSec: toNullableNumber(report.intervalOccupiedWorkSec),
    intervalResidualRestSec: toNullableNumber(report.intervalResidualRestSec),
    knownOccupiedWorkSecSum: toNullableNumber(report.knownOccupiedWorkSecSum),
    evaluableMovementsCount,
    notEvaluableMovementsCount,
    movements,
    verifiedMovements,
    missingTimeMovements,
    temporalViolations,
    missingData,
    rationale
  };
}

function mapContinuousTemporalFeasibility(
  report: ContinuousTemporalFeasibilityReport
): MetconUiContinuousTemporalFeasibility {
  const temporalViolations = toStringArray(report.temporalViolations);
  const missingData = toStringArray(report.missingData);
  const rationale = toStringArray(report.rationale);
  const hasHardViolations = report.hasHardViolations === true;
  const isCertifiedFeasible = report.isCertifiedFeasible === true;

  const semantics = buildTemporalSemantics({
    protocolType: report.protocolType,
    status: report.status,
    hasHardViolations,
    isCertifiedFeasible,
    violationsCount: temporalViolations.length,
    evaluableMovementsCount: 0,
    totalMovementsCount: null
  });

  return {
    protocolType: report.protocolType,
    status: report.status,
    hasHardViolations,
    isCertifiedFeasible,
    semanticState: semantics.semanticState,
    tone: semantics.tone,
    displayTier: semantics.displayTier,
    badgeLabel: semantics.badgeLabel,
    summary: semantics.summary,
    durationMin: toNullableNumber(report.durationMin),
    timeCapSec: toNullableNumber(report.timeCapSec),
    targetRounds: toNullableNumber(report.targetRounds),
    temporalViolations,
    missingData,
    rationale
  };
}

export function mapTemporalFeasibilityToUi(
  report: MetconTemporalFeasibilityReport | undefined
): MetconUiTemporalFeasibility | null {
  if (!report) {
    return null;
  }
  if (report.protocolType === 'emom') {
    return mapEmomTemporalFeasibility(report);
  }
  if (report.protocolType === 'interval') {
    return null;
  }
  return mapContinuousTemporalFeasibility(report);
}

export function mapFallbackDiagnosticsToUi(
  diag: MetconFallbackDiagnostics | undefined
): MetconUiFallbackInfo | null {
  if (!diag) {
    return null;
  }

  const countReduced = diag.countReduced === true;
  const conditionalAdmittedByFallback = diag.conditionalAdmittedByFallback === true;
  const hasFallbackApplied =
    diag.appliedLevel !== 'none' || countReduced || conditionalAdmittedByFallback;

  let summary: string | null = null;
  if (countReduced && conditionalAdmittedByFallback) {
    summary =
      'Applicati adattamenti controllati (riduzione controllata dei movimenti e ammissione di varianti condizionali), mantenendo tutti i vincoli obbligatori.';
  } else if (countReduced) {
    summary =
      'Ridotto in modo controllato il numero di movimenti funzionali per ottenere una proposta valida, mantenendo tutti i vincoli obbligatori.';
  } else if (conditionalAdmittedByFallback) {
    summary =
      'Ammesse varianti condizionali compatibili con tutti i vincoli obbligatori.';
  }

  return {
    appliedLevel: diag.appliedLevel,
    hasFallbackApplied,
    countReduced,
    conditionalAdmittedByFallback,
    hardConstraintsPreserved: Boolean(diag.hardConstraintsPreserved),
    exhaustedAllPermittedLevels: diag.exhaustedAllPermittedLevels === true,
    summary
  };
}

function extractAdditionalDiagnosticNotes(params: {
  gen: GeneratedMetcon;
  unsupportedFormats: readonly MetconEngineSupportedProfileFormat[];
  fallbackInfo: MetconUiFallbackInfo | null;
}): string[] {
  const { gen, unsupportedFormats, fallbackInfo } = params;
  const rawReasons = toStringArray(gen.reasons);
  if (rawReasons.length === 0) {
    return [];
  }

  const excludedExact = new Set<string>();
  const coherenceSummary = gen.protocolCoherence?.summary;
  if (typeof coherenceSummary === 'string' && coherenceSummary.trim().length > 0) {
    excludedExact.add(coherenceSummary.trim());
  }
  const capabilityLimit = gen.protocolCoherence?.engineCapabilityLimit;
  if (typeof capabilityLimit === 'string' && capabilityLimit.trim().length > 0) {
    excludedExact.add(capabilityLimit.trim());
  }

  const excludeStandaloneDefault =
    gen.profileSource === 'standalone_default' && gen.profileId != null;
  const excludeUnsupportedFormats = unsupportedFormats.length > 0;
  const excludeFallbackLevel1 = fallbackInfo?.countReduced === true;
  const excludeFallbackLevel2 = fallbackInfo?.conditionalAdmittedByFallback === true;

  const result: string[] = [];
  const seen = new Set<string>();

  for (const reason of rawReasons) {
    const trimmed = reason.trim();
    if (trimmed.length === 0) continue;
    if (excludedExact.has(trimmed) || seen.has(trimmed)) continue;
    if (
      excludeStandaloneDefault &&
      /^Profilo applicato di default in modalità standalone\b/i.test(trimmed)
    ) {
      continue;
    }
    if (excludeUnsupportedFormats && /^Coerenza formati profilo\b/i.test(trimmed)) {
      continue;
    }
    if (excludeFallbackLevel1 && /^Fallback D-06 Livello 1:/i.test(trimmed)) {
      continue;
    }
    if (excludeFallbackLevel2 && /^Fallback D-06 Livello 2:/i.test(trimmed)) {
      continue;
    }

    seen.add(trimmed);
    result.push(trimmed);
  }

  return result;
}

export function createDefaultMetconUiOptions(): MetconGenerationUiOptions {
  return {
    profileId: undefined,
    intensity: undefined,
    userLevel: DEFAULT_METCON_USER_LEVEL
  };
}

export function hasCustomMetconUiOptions(options: MetconGenerationUiOptions): boolean {
  return (
    options.profileId !== undefined ||
    options.intensity !== undefined ||
    options.userLevel !== DEFAULT_METCON_USER_LEVEL
  );
}

function normalizeDurationFilter(
  value: MetconDurationFilter | undefined
): MetconDurationFilter | undefined {
  if (typeof value === 'number' && value === 0) {
    return 0;
  }
  return value;
}

export function createMetconGenerationOptionsSnapshot(
  input: MetconGenerationOptionsSnapshotInput
): MetconGenerationOptionsSnapshot {
  return Object.freeze({
    profileId: input.profileId,
    intensity: input.intensity,
    userLevel: input.userLevel,
    durationFilter: normalizeDurationFilter(input.durationFilter),
    functionalCountFilter: input.functionalCountFilter,
    typeFilter: input.typeFilter,
    bodyweightOnlyFilter: input.bodyweightOnlyFilter
  });
}

export function areMetconGenerationOptionsSnapshotsEqual(
  a: MetconGenerationOptionsSnapshot,
  b: MetconGenerationOptionsSnapshot
): boolean {
  return (
    Object.is(a.profileId, b.profileId) &&
    Object.is(a.intensity, b.intensity) &&
    Object.is(a.userLevel, b.userLevel) &&
    Object.is(
      normalizeDurationFilter(a.durationFilter),
      normalizeDurationFilter(b.durationFilter)
    ) &&
    Object.is(a.functionalCountFilter, b.functionalCountFilter) &&
    Object.is(a.typeFilter, b.typeFilter) &&
    Object.is(a.bodyweightOnlyFilter, b.bodyweightOnlyFilter)
  );
}

export function extractMetconUiDiagnostics(
  gen: GeneratedMetcon
): MetconUiDiagnosticsState | null {
  const unsupported = Array.isArray(
    gen.selectionDiagnostics?.filteredUnsupportedProfileFormats
  )
    ? [...gen.selectionDiagnostics.filteredUnsupportedProfileFormats]
    : [];
  const protocolCoherence = mapProtocolCoherenceToUi(gen.protocolCoherence);
  const temporalFeasibility = mapTemporalFeasibilityToUi(gen.temporalFeasibility);
  const fallbackInfo = mapFallbackDiagnosticsToUi(gen.fallbackDiagnostics);
  const additionalNotes = extractAdditionalDiagnosticNotes({
    gen,
    unsupportedFormats: unsupported,
    fallbackInfo
  });
  const generationOutcome = formatGenerationOutcome(gen.status);

  const hasAnyDiagnosticSignal =
    gen.profileSource !== undefined ||
    unsupported.length > 0 ||
    protocolCoherence !== null ||
    temporalFeasibility !== null ||
    fallbackInfo !== null ||
    additionalNotes.length > 0 ||
    !generationOutcome.isComplete;

  if (!hasAnyDiagnosticSignal) {
    return null;
  }

  return {
    profileId: gen.profileId ?? null,
    profileSource: gen.profileSource,
    filteredUnsupportedProfileFormats: unsupported,
    generationOutcome,
    protocolCoherence,
    temporalFeasibility,
    engineCapabilityLimit: protocolCoherence?.engineCapabilityLimit ?? null,
    fallbackInfo,
    additionalNotes
  };
}

export function formatProfileSourcePresentation(
  diag: MetconUiDiagnosticsState
): MetconProfileSourcePresentation | null {
  if (!diag.profileSource) {
    return null;
  }

  if (diag.profileSource === 'explicit_user') {
    const profile = getConditioningProfile(diag.profileId);
    const label = profile?.label ?? diag.profileId ?? 'Personalizzato';
    return {
      badgeLabel: 'Profilo selezionato',
      message: `Profilo selezionato: ${label}.`,
      tone: 'explicit'
    };
  }

  if (diag.profileSource === 'standalone_default') {
    const profile = getConditioningProfile(
      diag.profileId ?? DEFAULT_STANDALONE_CONDITIONING_PROFILE_ID
    );
    const label = profile?.label ?? 'Resistenza aerobica';
    return {
      badgeLabel: 'Profilo predefinito automatico',
      message: `Applicato automaticamente Aerobic Endurance (${label}) in modalità standalone.`,
      tone: 'default'
    };
  }

  return {
    badgeLabel: 'Nessun profilo specificato',
    message: 'Nessun profilo esplicito applicato: generazione guidata dal contesto.',
    tone: 'unspecified'
  };
}

export function formatUnsupportedProfileFormatsMessage(
  formats: readonly MetconEngineSupportedProfileFormat[]
): string | null {
  if (formats.length === 0) {
    return null;
  }
  const labels = formats.map(fmt => UNSUPPORTED_FORMAT_HUMAN_LABELS[fmt] ?? fmt);
  return `Alcune preferenze di formato del profilo (${labels.join(', ')}) non sono state applicate perché non supportate dal generatore.`;
}

export function getModeAutomaticProfileHint(modeContext: MetconUiModeContext): string {
  if (modeContext === 'standalone') {
    return 'Con "Automatico" in modalità standalone viene applicato il profilo predefinito Aerobic Endurance.';
  }
  if (modeContext === 'planned') {
    return 'Con "Automatico" nella scheda non viene forzato alcun profilo esplicito.';
  }
  return 'Con "Automatico" in seduta attiva non viene applicato alcun profilo esplicito.';
}
