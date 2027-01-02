/**
 * Pure Declarative Profile × Format Prescription Specification & Contract Validators (M.PS-1).
 *
 * Strictly declarative and deterministic:
 * - Zero prescription scaling formulas or numeric coefficients (reserved to M.PS-2/M.PS-3).
 * - Zero physiological thresholds or arbitrary W:R ratios.
 * - Zero `Math.random()`, zero `localStorage`, zero React/UI or `metconGenerator.ts` dependencies.
 */

import type {
  ConditioningProfileId,
  MetconEngineResolution,
  MetconEngineDiagnostic,
  MetconFormatDomainPolicySpec,
  MetconIntervalOptions,
  MetconPrescriptionContext,
  MetconPrescriptionFormat,
  MetconPrescriptionMovementDescriptor,
  MetconPrescriptionResolvedConstraints,
  MetconPrescriptionResult,
  MetconPrescriptionTimeWindow,
  MetconProfileFormatPrescriptionRule,
  NormalizedMetconGenerationRequest,
} from '../types/metconEngine';
import type { MetconPrescriptionUnit } from '../types/workout';
import {
  CONDITIONING_PROFILE_REGISTRY,
  METCON_MAX_TOTAL_MOVEMENTS,
  MISSING_ATHLETIC_CAPACITY_DECLARATION,
  resolveEffectiveIntensityState,
} from './metconProfiles';
import {
  VALID_METCON_PRESCRIPTION_UNIT_SET,
  getEvenIntegersInRange,
  isPrescriptionParityValid,
  isValidMetconLaterality,
  requiresEvenRepCount,
} from './metconCatalog';
import {
  VALID_METCON_EMOM_MODES,
  evaluateWorkRestCharacterFormatCoherence,
} from './metconTiming';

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

export const METCON_PRESCRIPTION_FORMATS: readonly MetconPrescriptionFormat[] =
  Object.freeze(['amrap', 'for_time', 'emom', 'interval'] as const);

const VALID_PRESCRIPTION_FORMAT_SET = new Set<string>(METCON_PRESCRIPTION_FORMATS);

/**
 * Format-level structural responsibilities and hard semantic boundaries (D5).
 */
export const METCON_FORMAT_DOMAIN_POLICIES: Readonly<
  Record<MetconPrescriptionFormat, MetconFormatDomainPolicySpec>
> = deepFreeze({
  amrap: {
    format: 'amrap',
    prescribesTotalRoundsInAdvance: false,
    treatsDurationInputAsUpperCap: false,
    supportsCumulativeSlotSharing: false,
    supportsExplicitStationRestStructure: false,
    temporalEvaluabilityScope:
      'not_evaluable: la durata definisce la finestra continua, non il ritmo per giro né i round completati.',
    coreResponsibilities: [
      'Tenere rigorosamente distinta la quantità per giro dai giri effettivamente completati.',
      'Evitare crescita lineare della quantità per stazione al crescere di durationMin.',
      'Modulare la densità per stazione considerando il numero effettivo di stazioni e il profilo.',
    ],
    forbiddenShortcuts: [
      'Mai impostare structuralRounds come round target obbligatori in AMRAP.',
      'Mai moltiplicare o alzare linearmente le ripetizioni per giro all’aumentare dei minuti.',
      'Mai stimare i giri futuri o il tempo per giro senza dati esecutivi reali.',
    ],
  },
  for_time: {
    format: 'for_time',
    prescribesTotalRoundsInAdvance: true,
    treatsDurationInputAsUpperCap: true,
    supportsCumulativeSlotSharing: false,
    supportsExplicitStationRestStructure: false,
    temporalEvaluabilityScope:
      'not_evaluable salvo blocchi puramente temporizzati; timeCapSec rappresenta esclusivamente un tetto massimo.',
    coreResponsibilities: [
      'Trattare timeCapSec come limite massimo superiore (cap), mai come durata obiettivo da riempire.',
      'Calibrare congiuntamente structuralRounds e quantità per stazione in funzione di cap, stazioni, profilo e intensità.',
      'Segnalare esplicitamente la non certificabilità temporale di unità non temporizzate.',
    ],
    forbiddenShortcuts: [
      'Mai moltiplicare proporzionalmente il volume al crescere del timeCapSec.',
      'Mai fissare targetRounds ignorando timeCapSec e numero/peso delle stazioni.',
      'Mai certificare la fattibilità temporale di ripetizioni, metri o calorie tramite cadenze inventate.',
    ],
  },
  emom: {
    format: 'emom',
    prescribesTotalRoundsInAdvance: true,
    treatsDurationInputAsUpperCap: false,
    supportsCumulativeSlotSharing: true,
    supportsExplicitStationRestStructure: false,
    temporalEvaluabilityScope:
      'evaluable esclusivamente quando tutte le stazioni usano l’unità secondi con somma <= slot; altrimenti not_evaluable o partially_evaluable.',
    coreResponsibilities: [
      'Distinguere rigorosamente alternating_station (slot singolo) da all_movements (slot condiviso cumulativo).',
      'Applicare un budget cumulativo alle stazioni condivise in all_movements anziché scalarle indipendentemente.',
      'Separare la verifica aritmetica certa delle unità secondi dalla plausibilità non certificabile di rep/metri/calorie.',
    ],
    forbiddenShortcuts: [
      'Mai sommare 4–6 stazioni non temporizzate al proprio minimo indipendente dentro un singolo minuto.',
      'Mai convertire ripetizioni, metri o calorie in secondi per forzare evaluable.',
    ],
  },
  interval: {
    format: 'interval',
    prescribesTotalRoundsInAdvance: true,
    treatsDurationInputAsUpperCap: false,
    supportsCumulativeSlotSharing: false,
    supportsExplicitStationRestStructure: true,
    temporalEvaluabilityScope:
      'evaluable quando tutte le stazioni sono duration-triggered, partially_evaluable con mix, not_evaluable con sole stazioni prescription.',
    coreResponsibilities: [
      'Distinguere stazioni temporizzate (duration) da stazioni a completamento (prescription).',
      'Preservare la distinzione tra durata prescritta deterministica e durata valutabile/non valutabile.',
      'Rispettare desiredDurationSec tramite calibrazione matematica su griglia quando possibile senza falsi fallimenti PRNG.',
    ],
    forbiddenShortcuts: [
      'Mai convertire unità a completamento in secondi per rendere artificialmente valutabile la sequenza.',
      'Mai inventare recuperi nascosti o rapporti lavoro:recupero universali non dichiarati.',
      'Mai alterare i contratti di esecuzione di intervalEngine.ts.',
    ],
  },
});

function buildRule(
  profileId: ConditioningProfileId,
  format: MetconPrescriptionFormat,
  spec: Omit<
    MetconProfileFormatPrescriptionRule,
    'profileId' | 'format' | 'coherenceStatus' | 'isCoherentCombination' | 'explicitUserOverrideAllowed'
  >
): MetconProfileFormatPrescriptionRule {
  const profile = CONDITIONING_PROFILE_REGISTRY[profileId];
  const coherence = evaluateWorkRestCharacterFormatCoherence(
    profile.workRestCharacter,
    format
  );
  return {
    profileId,
    format,
    coherenceStatus: coherence.compatibility,
    isCoherentCombination: coherence.compatibility === 'aligned',
    explicitUserOverrideAllowed: true,
    ...spec,
  };
}

/**
 * Complete declarative 5 Profiles × 4 Formats matrix (D4).
 * Zero numeric scaling coefficients, percentages, or W:R ratios.
 */
export const METCON_PROFILE_FORMAT_PRESCRIPTION_MATRIX: Readonly<
  Record<
    ConditioningProfileId,
    Readonly<Record<MetconPrescriptionFormat, MetconProfileFormatPrescriptionRule>>
  >
> = deepFreeze({
  aerobic_endurance: {
    amrap: buildRule('aerobic_endurance', 'amrap', {
      operationalIntent:
        'Continuità ciclica sostenibile lungo l’intera finestra senza accumulo di pause per cedimento locale.',
      doseBandIntent: 'moderate_sustainable',
      workStyle: 'continuous_steady',
      recoveryMarginIntent: 'minimal_transition',
      stationDensityIntent: 'balanced_stations',
      durationScalingIntent: 'sustainability_over_long_windows_non_linear',
      unitPreferenceHint: 'favor_cyclic_distance_or_calories',
      intensityModulationMode: 'dose_and_pace_within_profile',
      emomModePreference: 'not_applicable',
      intensityDoseBands: {
        controlled: 'compact_low',
        challenging: 'moderate_sustainable',
        peak: 'balanced_central',
      },
      unspecifiedIntensityDoseBand: 'moderate_sustainable',
      engineLevers: [
        'Contenere la dose per giro su finestre lunghe per preservare cadenza costante.',
        'Favorire unità cicliche (calorie/metri) quando disponibili su ergometri e corsa.',
        'Ridurre ulteriormente le ripetizioni per stazione con alto numero di stazioni.',
      ],
      formatConstraintNotes: [
        'Quantità per giro distinta dai giri completati.',
        'Nessuna stima temporale inventata per il tempo a giro.',
      ],
    }),
    for_time: buildRule('aerobic_endurance', 'for_time', {
      operationalIntent:
        'Completamento regolare e sostenibile entro il time cap evitando sprint prematuri o stalli.',
      doseBandIntent: 'moderate_sustainable',
      workStyle: 'continuous_steady',
      recoveryMarginIntent: 'controlled_margin',
      stationDensityIntent: 'balanced_stations',
      durationScalingIntent: 'cap_bounded_rounds_and_dose',
      unitPreferenceHint: 'favor_cyclic_distance_or_calories',
      intensityModulationMode: 'rounds_and_dose_joint_within_cap',
      emomModePreference: 'not_applicable',
      intensityDoseBands: {
        controlled: 'compact_low',
        challenging: 'moderate_sustainable',
        peak: 'balanced_central',
      },
      unspecifiedIntensityDoseBand: 'moderate_sustainable',
      engineLevers: [
        'Calibrare congiuntamente structuralRounds e quantità per stazione in relazione al timeCapSec.',
        'Combinazione non ideale (soft_mismatch) segnalata ma consentita su richiesta esplicita.',
      ],
      formatConstraintNotes: [
        'timeCapSec funge esclusivamente da tetto superiore massimo.',
        'Fattibilità temporale resta non certificabile per unità non temporizzate.',
      ],
    }),
    emom: buildRule('aerobic_endurance', 'emom', {
      operationalIntent:
        'Cadenza regolare su turni prevedibili con margine aerobico costante tra gli slot.',
      doseBandIntent: 'moderate_sustainable',
      workStyle: 'continuous_steady',
      recoveryMarginIntent: 'controlled_margin',
      stationDensityIntent: 'alternating_preferred_over_all_movements',
      durationScalingIntent: 'slot_arithmetic_and_cumulative_budget',
      unitPreferenceHint: 'favor_cyclic_distance_or_calories',
      intensityModulationMode: 'slot_margin_and_dose_within_window',
      emomModePreference: 'alternating_station_preferred',
      intensityDoseBands: {
        controlled: 'compact_low',
        challenging: 'moderate_sustainable',
        peak: 'balanced_central',
      },
      unspecifiedIntensityDoseBand: 'moderate_sustainable',
      engineLevers: [
        'Preferire alternating_station con buon margine residuo nello slot.',
        'In all_movements limitare e ripartire cumulativamente il budget delle stazioni.',
      ],
      formatConstraintNotes: [
        'Solo stazioni completamente in secondi permettono verifica aritmetica certa.',
      ],
    }),
    interval: buildRule('aerobic_endurance', 'interval', {
      operationalIntent:
        'Lavoro intervallato fluido e ripetibile con stazioni sostenibili e recuperi contenuti.',
      doseBandIntent: 'moderate_sustainable',
      workStyle: 'continuous_steady',
      recoveryMarginIntent: 'controlled_margin',
      stationDensityIntent: 'balanced_stations',
      durationScalingIntent: 'grid_calibrated_to_target_duration',
      unitPreferenceHint: 'favor_timed_seconds_when_available',
      intensityModulationMode: 'burst_duration_vs_sustainable_duration',
      emomModePreference: 'not_applicable',
      intensityDoseBands: {
        controlled: 'moderate_sustainable',
        challenging: 'balanced_central',
        peak: 'moderate_high_density',
      },
      unspecifiedIntensityDoseBand: 'moderate_sustainable',
      engineLevers: [
        'Privilegiare durate stazione medio-lunghe su griglia pulita quando temporizzate.',
        'Rispettare desiredDurationSec senza introdurre recuperi non configurati.',
      ],
      formatConstraintNotes: [
        'Coerenza complessiva subordinata a restMode e durata concreta delle stazioni.',
      ],
    }),
  },

  metabolic_threshold: {
    amrap: buildRule('metabolic_threshold', 'amrap', {
      operationalIntent:
        'Densità metabolica elevata e sostenuta su stazioni complementari con transizioni ridotte.',
      doseBandIntent: 'balanced_central',
      workStyle: 'sustained_threshold',
      recoveryMarginIntent: 'minimal_transition',
      stationDensityIntent: 'high_turnover_couplet_triplet',
      durationScalingIntent: 'sustainability_over_long_windows_non_linear',
      unitPreferenceHint: 'natural_movement_unit',
      intensityModulationMode: 'dose_and_pace_within_profile',
      emomModePreference: 'not_applicable',
      intensityDoseBands: {
        controlled: 'moderate_sustainable',
        challenging: 'balanced_central',
        peak: 'moderate_high_density',
      },
      unspecifiedIntensityDoseBand: 'balanced_central',
      engineLevers: [
        'Favorire rotazioni rapide su couplet/triplet o dosi centrali equilibrate su più stazioni.',
        'Contenere il rischio di stallo sulle serie tecniche ad alto numero di ripetizioni.',
      ],
      formatConstraintNotes: [
        'Nessuna crescita lineare con la durata finestra AMRAP.',
      ],
    }),
    for_time: buildRule('metabolic_threshold', 'for_time', {
      operationalIntent:
        'Task metabolico denso con pressione costante sul ritmo entro il time cap disponibile.',
      doseBandIntent: 'balanced_central',
      workStyle: 'sustained_threshold',
      recoveryMarginIntent: 'minimal_transition',
      stationDensityIntent: 'high_turnover_couplet_triplet',
      durationScalingIntent: 'cap_bounded_rounds_and_dose',
      unitPreferenceHint: 'natural_movement_unit',
      intensityModulationMode: 'rounds_and_dose_joint_within_cap',
      emomModePreference: 'not_applicable',
      intensityDoseBands: {
        controlled: 'moderate_sustainable',
        challenging: 'balanced_central',
        peak: 'moderate_high_density',
      },
      unspecifiedIntensityDoseBand: 'balanced_central',
      engineLevers: [
        'Bilanciare structuralRounds e densità per giro rispetto a timeCapSec e numero stazioni.',
        'Evitare accumuli di volume incompatibili con time cap brevi.',
      ],
      formatConstraintNotes: [
        'timeCapSec è limite massimo e non tempo stimato di completamento.',
      ],
    }),
    emom: buildRule('metabolic_threshold', 'emom', {
      operationalIntent:
        'Turno metabolico serrato con alta regolarità di esecuzione dentro lo slot.',
      doseBandIntent: 'balanced_central',
      workStyle: 'sustained_threshold',
      recoveryMarginIntent: 'controlled_margin',
      stationDensityIntent: 'alternating_preferred_over_all_movements',
      durationScalingIntent: 'slot_arithmetic_and_cumulative_budget',
      unitPreferenceHint: 'natural_movement_unit',
      intensityModulationMode: 'slot_margin_and_dose_within_window',
      emomModePreference: 'all_movements_with_cumulative_cap',
      intensityDoseBands: {
        controlled: 'moderate_sustainable',
        challenging: 'balanced_central',
        peak: 'moderate_high_density',
      },
      unspecifiedIntensityDoseBand: 'balanced_central',
      engineLevers: [
        'In all_movements imporre tetto cumulativo stretto per evitare saturazione dello slot.',
        'Segnalare soft_mismatch per intervalli fissi che possono frammentare la densità continua.',
      ],
      formatConstraintNotes: [
        'Separazione rigorosa tra verificare aritmeticamente secondi e non certificare rep/cal/m.',
      ],
    }),
    interval: buildRule('metabolic_threshold', 'interval', {
      operationalIntent:
        'Blocchi di lavoro densi e ripetibili con recupero strutturato misurato tra stazioni o round.',
      doseBandIntent: 'balanced_central',
      workStyle: 'sustained_threshold',
      recoveryMarginIntent: 'controlled_margin',
      stationDensityIntent: 'balanced_stations',
      durationScalingIntent: 'grid_calibrated_to_target_duration',
      unitPreferenceHint: 'favor_timed_seconds_when_available',
      intensityModulationMode: 'burst_duration_vs_sustainable_duration',
      emomModePreference: 'not_applicable',
      intensityDoseBands: {
        controlled: 'moderate_sustainable',
        challenging: 'balanced_central',
        peak: 'moderate_high_density',
      },
      unspecifiedIntensityDoseBand: 'balanced_central',
      engineLevers: [
        'Calibrare le durate sulla fascia centrale di soglia e allinearle a desiredDurationSec su griglia.',
        'Non aggiungere pause non richieste quando restMode === "none".',
      ],
      formatConstraintNotes: [
        'Stazioni timed e prescription mantengono trigger e valutabilità distinti.',
      ],
    }),
  },

  strength_endurance: {
    amrap: buildRule('strength_endurance', 'amrap', {
      operationalIntent:
        'Accumulo controllato di volume su pattern di forza resistente evitando cedimenti tecnici.',
      doseBandIntent: 'compact_low',
      workStyle: 'controlled_muscular_sets',
      recoveryMarginIntent: 'controlled_margin',
      stationDensityIntent: 'balanced_stations',
      durationScalingIntent: 'sustainability_over_long_windows_non_linear',
      unitPreferenceHint: 'favor_reps_for_resistance',
      intensityModulationMode: 'dose_and_pace_within_profile',
      emomModePreference: 'not_applicable',
      intensityDoseBands: {
        controlled: 'compact_low',
        challenging: 'moderate_sustainable',
        peak: 'balanced_central',
      },
      unspecifiedIntensityDoseBand: 'compact_low',
      engineLevers: [
        'Mantenere set ripetibili e compatti sui movimenti di forza o carico esterno.',
        'Applicare guardrail conservativo sui movimenti tecnicamente complessi indipendentemente da intensity.',
      ],
      formatConstraintNotes: [
        'soft_mismatch segnalato per assenza di pause strutturate tra i set resistivi.',
      ],
    }),
    for_time: buildRule('strength_endurance', 'for_time', {
      operationalIntent:
        'Serie muscolari ordinate e pulite su round controllati entro il time cap.',
      doseBandIntent: 'moderate_sustainable',
      workStyle: 'controlled_muscular_sets',
      recoveryMarginIntent: 'controlled_margin',
      stationDensityIntent: 'low_station_count_preferred',
      durationScalingIntent: 'cap_bounded_rounds_and_dose',
      unitPreferenceHint: 'favor_reps_for_resistance',
      intensityModulationMode: 'rounds_and_dose_joint_within_cap',
      emomModePreference: 'not_applicable',
      intensityDoseBands: {
        controlled: 'compact_low',
        challenging: 'moderate_sustainable',
        peak: 'balanced_central',
      },
      unspecifiedIntensityDoseBand: 'moderate_sustainable',
      engineLevers: [
        'Regolare round e ripetizioni insieme per evitare stalli su movimenti resistivi.',
        'Limitare l’esposizione a set eccessivi su movimenti heavy_barbell_cycling.',
      ],
      formatConstraintNotes: [
        'soft_mismatch segnalato per formato continuo su obiettivo a transizioni controllate.',
      ],
    }),
    emom: buildRule('strength_endurance', 'emom', {
      operationalIntent:
        'Set di forza resistente ripetibili in finestra dedicata con transizioni ordinate e recupero residuo.',
      doseBandIntent: 'moderate_sustainable',
      workStyle: 'controlled_muscular_sets',
      recoveryMarginIntent: 'controlled_margin',
      stationDensityIntent: 'alternating_preferred_over_all_movements',
      durationScalingIntent: 'slot_arithmetic_and_cumulative_budget',
      unitPreferenceHint: 'favor_reps_for_resistance',
      intensityModulationMode: 'slot_margin_and_dose_within_window',
      emomModePreference: 'alternating_station_preferred',
      intensityDoseBands: {
        controlled: 'compact_low',
        challenging: 'moderate_sustainable',
        peak: 'balanced_central',
      },
      unspecifiedIntensityDoseBand: 'moderate_sustainable',
      engineLevers: [
        'Formato di elezione: favorire alternating_station con margine sufficiente al cambio stazione.',
        'In all_movements proteggere la qualità esecutiva riducendo drasticamente il numero/volume stazioni.',
      ],
      formatConstraintNotes: [
        'Un eventuale carico esterno resta qualitativo (nessun kg automatico in M.PS-1..M.PS-3).',
      ],
    }),
    interval: buildRule('strength_endurance', 'interval', {
      operationalIntent:
        'Lavoro di resistenza muscolare per stazione o circuito con pause esplicite a supporto della tecnica.',
      doseBandIntent: 'moderate_sustainable',
      workStyle: 'controlled_muscular_sets',
      recoveryMarginIntent: 'explicit_rest_required',
      stationDensityIntent: 'balanced_stations',
      durationScalingIntent: 'grid_calibrated_to_target_duration',
      unitPreferenceHint: 'favor_reps_for_resistance',
      intensityModulationMode: 'burst_duration_vs_sustainable_duration',
      emomModePreference: 'not_applicable',
      intensityDoseBands: {
        controlled: 'compact_low',
        challenging: 'moderate_sustainable',
        peak: 'balanced_central',
      },
      unspecifiedIntensityDoseBand: 'moderate_sustainable',
      engineLevers: [
        'Supportare stazioni a completamento (prescription) con dosi pulite senza convertirle in secondi.',
        'Applicare il guardrail tecnico sui movimenti complessi in presenza di alte ripetizioni.',
      ],
      formatConstraintNotes: [
        'La presenza di stazioni prescription mantiene la sequenza partially_evaluable o not_evaluable.',
      ],
    }),
  },

  power_sprint: {
    amrap: buildRule('power_sprint', 'amrap', {
      operationalIntent:
        'Combinazione incompatibile con il recupero breve ad alta potenza; se forzata dall’utente, contenere i set in brevi raffiche compatte.',
      doseBandIntent: 'short_explosive',
      workStyle: 'short_burst_with_recovery',
      recoveryMarginIntent: 'ample_recovery_margin',
      stationDensityIntent: 'low_station_count_preferred',
      durationScalingIntent: 'sustainability_over_long_windows_non_linear',
      unitPreferenceHint: 'natural_movement_unit',
      intensityModulationMode: 'burst_duration_vs_sustainable_duration',
      emomModePreference: 'not_applicable',
      intensityDoseBands: {
        controlled: 'compact_low',
        challenging: 'short_explosive',
        peak: 'short_explosive',
      },
      unspecifiedIntensityDoseBand: 'short_explosive',
      engineLevers: [
        'Non bloccare la scelta esplicita ma contenere la quantità per stazione nella fascia bassa/esplosiva.',
        'Preservare l’avviso di incompatibilità strutturale (short_burst_high_rest su continuo).',
      ],
      formatConstraintNotes: [
        'Mai presentare un AMRAP come stimolo alattacido certificato.',
      ],
    }),
    for_time: buildRule('power_sprint', 'for_time', {
      operationalIntent:
        'Combinazione strutturalmente incoerente; su richiesta esplicita privilegiare round compatti e set esplosivi contenuti entro il cap.',
      doseBandIntent: 'short_explosive',
      workStyle: 'short_burst_with_recovery',
      recoveryMarginIntent: 'ample_recovery_margin',
      stationDensityIntent: 'low_station_count_preferred',
      durationScalingIntent: 'cap_bounded_rounds_and_dose',
      unitPreferenceHint: 'natural_movement_unit',
      intensityModulationMode: 'rounds_and_dose_joint_within_cap',
      emomModePreference: 'not_applicable',
      intensityDoseBands: {
        controlled: 'compact_low',
        challenging: 'short_explosive',
        peak: 'short_explosive',
      },
      unspecifiedIntensityDoseBand: 'short_explosive',
      engineLevers: [
        'Limitare round e dose per stazione rispetto a timeCapSec per evitare accumuli lenti e lattacidi.',
        'Applicare guardrail tecnico forte su movimenti balistici/olimpici.',
      ],
      formatConstraintNotes: [
        'Combinazione incompatibile dichiarata esplicitamente senza bloccare la richiesta utente.',
      ],
    }),
    emom: buildRule('power_sprint', 'emom', {
      operationalIntent:
        'Sforzi brevi ad alta intensità all’inizio dello slot garantendo ampio margine residuo di recupero.',
      doseBandIntent: 'short_explosive',
      workStyle: 'short_burst_with_recovery',
      recoveryMarginIntent: 'ample_recovery_margin',
      stationDensityIntent: 'alternating_preferred_over_all_movements',
      durationScalingIntent: 'slot_arithmetic_and_cumulative_budget',
      unitPreferenceHint: 'favor_timed_seconds_when_available',
      intensityModulationMode: 'burst_duration_vs_sustainable_duration',
      emomModePreference: 'alternating_station_preferred',
      intensityDoseBands: {
        controlled: 'compact_low',
        challenging: 'short_explosive',
        peak: 'short_explosive',
      },
      unspecifiedIntensityDoseBand: 'short_explosive',
      engineLevers: [
        'Con intensity "peak" accorciare la finestra di lavoro (short_explosive) per aumentare l’output e preservare ampio recupero residuo nello slot.',
        'Preferire sempre alternating_station su slot ampi (60s/90s) ed evitare all_movements densi.',
      ],
      formatConstraintNotes: [
        'Resta partial_approximation finché non esistono regole W:R esplicite validate o durate certificate per ogni stazione.',
      ],
    }),
    interval: buildRule('power_sprint', 'interval', {
      operationalIntent:
        'Sforzi brevi e massimali/sub-massimali con recuperi espliciti configurati a supporto della qualità neuromuscolare.',
      doseBandIntent: 'short_explosive',
      workStyle: 'short_burst_with_recovery',
      recoveryMarginIntent: 'explicit_rest_required',
      stationDensityIntent: 'low_station_count_preferred',
      durationScalingIntent: 'grid_calibrated_to_target_duration',
      unitPreferenceHint: 'favor_timed_seconds_when_available',
      intensityModulationMode: 'burst_duration_vs_sustainable_duration',
      emomModePreference: 'not_applicable',
      intensityDoseBands: {
        controlled: 'compact_low',
        challenging: 'short_explosive',
        peak: 'short_explosive',
      },
      unspecifiedIntensityDoseBand: 'short_explosive',
      engineLevers: [
        'Con intensity "peak" selezionare la fascia breve-esplosiva di [min, max], NON il massimo temporale della stazione.',
        'Calibrare su griglia compatibile con desiredDurationSec senza inventare restSec se non richiesti.',
      ],
      formatConstraintNotes: [
        'Nessun rapporto W:R universale inventato; eventuale restMode resta esplicito in intervalOptions.',
      ],
    }),
  },

  low_impact_aerobic: {
    amrap: buildRule('low_impact_aerobic', 'amrap', {
      operationalIntent:
        'Lavoro aerobico continuo a basso impatto articolare/lombare con ritmo uniforme e privo di picchi di fatica.',
      doseBandIntent: 'moderate_sustainable',
      workStyle: 'low_impact_continuous',
      recoveryMarginIntent: 'controlled_margin',
      stationDensityIntent: 'balanced_stations',
      durationScalingIntent: 'sustainability_over_long_windows_non_linear',
      unitPreferenceHint: 'favor_cyclic_distance_or_calories',
      intensityModulationMode: 'dose_and_pace_within_profile',
      emomModePreference: 'not_applicable',
      intensityDoseBands: {
        controlled: 'compact_low',
        challenging: 'moderate_sustainable',
        peak: 'balanced_central',
      },
      unspecifiedIntensityDoseBand: 'moderate_sustainable',
      engineLevers: [
        'Mantenere dosi controllate su movimenti a basso impatto (ergometri, carry, core stability).',
        'Evitare accumuli su singolo distretto articolare o lombare nelle finestre lunghe.',
      ],
      formatConstraintNotes: [
        'Non sostituisce mai eventuali limitazioni hard o esclusioni post-fatica dichiarate.',
      ],
    }),
    for_time: buildRule('low_impact_aerobic', 'for_time', {
      operationalIntent:
        'Progressione fluida e contenuta senza urgenza cronometrica eccessiva rispetto ai limiti di carico articolare.',
      doseBandIntent: 'compact_low',
      workStyle: 'low_impact_continuous',
      recoveryMarginIntent: 'controlled_margin',
      stationDensityIntent: 'balanced_stations',
      durationScalingIntent: 'cap_bounded_rounds_and_dose',
      unitPreferenceHint: 'favor_cyclic_distance_or_calories',
      intensityModulationMode: 'rounds_and_dose_joint_within_cap',
      emomModePreference: 'not_applicable',
      intensityDoseBands: {
        controlled: 'compact_low',
        challenging: 'moderate_sustainable',
        peak: 'balanced_central',
      },
      unspecifiedIntensityDoseBand: 'compact_low',
      engineLevers: [
        'Preferire round contenuti e dosi moderate coerenti con il timeCapSec.',
        'Segnalare soft_mismatch per pressione temporale intrinseca al formato For Time.',
      ],
      formatConstraintNotes: [
        'timeCapSec è solo limite superiore massimo.',
      ],
    }),
    emom: buildRule('low_impact_aerobic', 'emom', {
      operationalIntent:
        'Cadenza costante e controllata con ampio margine di recupero e transizioni ordinate a basso stress.',
      doseBandIntent: 'moderate_sustainable',
      workStyle: 'low_impact_continuous',
      recoveryMarginIntent: 'controlled_margin',
      stationDensityIntent: 'alternating_preferred_over_all_movements',
      durationScalingIntent: 'slot_arithmetic_and_cumulative_budget',
      unitPreferenceHint: 'favor_timed_seconds_when_available',
      intensityModulationMode: 'slot_margin_and_dose_within_window',
      emomModePreference: 'alternating_station_preferred',
      intensityDoseBands: {
        controlled: 'compact_low',
        challenging: 'moderate_sustainable',
        peak: 'balanced_central',
      },
      unspecifiedIntensityDoseBand: 'moderate_sustainable',
      engineLevers: [
        'Preferire alternating_station su slot confortevoli (60s/90s/120s) con margine residuo garantito.',
        'In all_movements mantenere budget condiviso molto conservativo.',
      ],
      formatConstraintNotes: [
        'Nessuna pretesa di prescrizione clinica.',
      ],
    }),
    interval: buildRule('low_impact_aerobic', 'interval', {
      operationalIntent:
        'Intervalli aerobici regolari a basso impatto con stazioni sostenibili e transizioni sicure.',
      doseBandIntent: 'moderate_sustainable',
      workStyle: 'low_impact_continuous',
      recoveryMarginIntent: 'controlled_margin',
      stationDensityIntent: 'balanced_stations',
      durationScalingIntent: 'grid_calibrated_to_target_duration',
      unitPreferenceHint: 'favor_timed_seconds_when_available',
      intensityModulationMode: 'burst_duration_vs_sustainable_duration',
      emomModePreference: 'not_applicable',
      intensityDoseBands: {
        controlled: 'moderate_sustainable',
        challenging: 'balanced_central',
        peak: 'balanced_central',
      },
      unspecifiedIntensityDoseBand: 'moderate_sustainable',
      engineLevers: [
        'Privilegiare lavoro ciclico regolare senza picchi esplosivi su griglia compatibile con desiredDurationSec.',
        'Mantenere separati durate prescritte e recupero esplicito.',
      ],
      formatConstraintNotes: [
        'La coerenza dipende dalle opzioni di recupero concrete selezionate.',
      ],
    }),
  },
});

/**
 * Neutral baseline rules when `profileId === null` (contextual executed/planned modes without profile).
 */
export const UNSPECIFIED_PROFILE_FORMAT_BASELINE: Readonly<
  Record<MetconPrescriptionFormat, MetconProfileFormatPrescriptionRule>
> = deepFreeze({
  amrap: {
    profileId: null,
    format: 'amrap',
    coherenceStatus: null,
    isCoherentCombination: true,
    explicitUserOverrideAllowed: true,
    operationalIntent:
      'Baseline neutra contestuale per AMRAP senza profilo esplicito: densità bilanciata per giro.',
    doseBandIntent: 'balanced_central',
    workStyle: 'continuous_steady',
    recoveryMarginIntent: 'minimal_transition',
    stationDensityIntent: 'balanced_stations',
    durationScalingIntent: 'sustainability_over_long_windows_non_linear',
    unitPreferenceHint: 'natural_movement_unit',
    intensityModulationMode: 'dose_and_pace_within_profile',
    emomModePreference: 'not_applicable',
    intensityDoseBands: {
      controlled: 'compact_low',
      challenging: 'balanced_central',
      peak: 'moderate_high_density',
    },
    unspecifiedIntensityDoseBand: 'moderate_sustainable',
    engineLevers: [
      'Usare fascia neutra modulata unicamente da intensità effettiva, numero stazioni e guardrail tecnici.',
    ],
    formatConstraintNotes: ['Nessun profilo inferito in modalità contestuale.'],
  },
  for_time: {
    profileId: null,
    format: 'for_time',
    coherenceStatus: null,
    isCoherentCombination: true,
    explicitUserOverrideAllowed: true,
    operationalIntent:
      'Baseline neutra contestuale per For Time senza profilo esplicito: round e dosi coerenti col cap.',
    doseBandIntent: 'balanced_central',
    workStyle: 'sustained_threshold',
    recoveryMarginIntent: 'controlled_margin',
    stationDensityIntent: 'balanced_stations',
    durationScalingIntent: 'cap_bounded_rounds_and_dose',
    unitPreferenceHint: 'natural_movement_unit',
    intensityModulationMode: 'rounds_and_dose_joint_within_cap',
    emomModePreference: 'not_applicable',
    intensityDoseBands: {
      controlled: 'compact_low',
      challenging: 'balanced_central',
      peak: 'moderate_high_density',
    },
    unspecifiedIntensityDoseBand: 'moderate_sustainable',
    engineLevers: [
      'Calibrare structuralRounds e quantità per stazione in modo coerente con timeCapSec.',
    ],
    formatConstraintNotes: ['Nessun profilo inferito in modalità contestuale.'],
  },
  emom: {
    profileId: null,
    format: 'emom',
    coherenceStatus: null,
    isCoherentCombination: true,
    explicitUserOverrideAllowed: true,
    operationalIntent:
      'Baseline neutra contestuale per EMOM senza profilo esplicito: rispetto stretto della finestra e del budget cumulativo.',
    doseBandIntent: 'moderate_sustainable',
    workStyle: 'controlled_muscular_sets',
    recoveryMarginIntent: 'controlled_margin',
    stationDensityIntent: 'alternating_preferred_over_all_movements',
    durationScalingIntent: 'slot_arithmetic_and_cumulative_budget',
    unitPreferenceHint: 'natural_movement_unit',
    intensityModulationMode: 'slot_margin_and_dose_within_window',
    emomModePreference: 'alternating_station_preferred',
    intensityDoseBands: {
      controlled: 'compact_low',
      challenging: 'moderate_sustainable',
      peak: 'balanced_central',
    },
    unspecifiedIntensityDoseBand: 'moderate_sustainable',
    engineLevers: [
      'Distinguere sempre alternating_station da all_movements con budget condiviso.',
    ],
    formatConstraintNotes: ['Nessun profilo inferito in modalità contestuale.'],
  },
  interval: {
    profileId: null,
    format: 'interval',
    coherenceStatus: null,
    isCoherentCombination: true,
    explicitUserOverrideAllowed: true,
    operationalIntent:
      'Baseline neutra contestuale per INTERVAL senza profilo esplicito: calibrazione su griglia rispetto alle opzioni.',
    doseBandIntent: 'balanced_central',
    workStyle: 'controlled_muscular_sets',
    recoveryMarginIntent: 'explicit_rest_required',
    stationDensityIntent: 'balanced_stations',
    durationScalingIntent: 'grid_calibrated_to_target_duration',
    unitPreferenceHint: 'favor_timed_seconds_when_available',
    intensityModulationMode: 'burst_duration_vs_sustainable_duration',
    emomModePreference: 'not_applicable',
    intensityDoseBands: {
      controlled: 'moderate_sustainable',
      challenging: 'balanced_central',
      peak: 'moderate_high_density',
    },
    unspecifiedIntensityDoseBand: 'moderate_sustainable',
    engineLevers: [
      'Calibrare su griglia compatibile con desiredDurationSec senza inventare restSec.',
    ],
    formatConstraintNotes: ['Nessun profilo inferito in modalità contestuale.'],
  },
});

export function getFormatDomainPolicy(
  format: MetconPrescriptionFormat
): MetconFormatDomainPolicySpec {
  return METCON_FORMAT_DOMAIN_POLICIES[format];
}

export function getProfileFormatPrescriptionRule(
  profileId: ConditioningProfileId | null,
  format: MetconPrescriptionFormat
): MetconProfileFormatPrescriptionRule {
  if (profileId === null) {
    return UNSPECIFIED_PROFILE_FORMAT_BASELINE[format];
  }
  return METCON_PROFILE_FORMAT_PRESCRIPTION_MATRIX[profileId][format];
}

function isPositiveFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Pure structural validator for `MetconPrescriptionContext` (D1 / D2 / D5).
 * Ensures missing data is never coerced to zero and `timeWindow.format` matches `format`.
 */
export function validateMetconPrescriptionContext(
  context: MetconPrescriptionContext
): MetconEngineResolution<MetconPrescriptionContext> {
  const diagnostics: MetconEngineDiagnostic[] = [];

  if (!VALID_PRESCRIPTION_FORMAT_SET.has(context.format)) {
    diagnostics.push({
      code: 'invalid_format',
      severity: 'error',
      field: 'format',
      message: `Formato prescrizione non supportato: "${String(context.format)}".`,
    });
  }

  if (
    context.profileId !== null &&
    (typeof context.profileId !== 'string' ||
      !Object.prototype.hasOwnProperty.call(CONDITIONING_PROFILE_REGISTRY, context.profileId))
  ) {
    diagnostics.push({
      code: 'invalid_profile_id',
      severity: 'error',
      field: 'profileId',
      message: `Profilo di condizionamento non riconosciuto: "${String(context.profileId)}".`,
    });
  }

  if (context.timeWindow.format !== context.format) {
    diagnostics.push({
      code: 'invalid_format',
      severity: 'error',
      field: 'timeWindow.format',
      message: `Incoerenza tra format ("${context.format}") e timeWindow.format ("${context.timeWindow.format}").`,
    });
  }

  const movementsArray = Array.isArray(context.movements) ? context.movements : null;
  if (!movementsArray) {
    diagnostics.push({
      code: 'invalid_request_object',
      severity: 'error',
      field: 'movements',
      message: 'Campo movements deve essere un array.',
    });
  }

  if (
    !Number.isInteger(context.stationsCount) ||
    context.stationsCount < 1 ||
    context.stationsCount > METCON_MAX_TOTAL_MOVEMENTS
  ) {
    diagnostics.push({
      code: 'invalid_movement_count',
      severity: 'error',
      field: 'stationsCount',
      message: `stationsCount deve essere un intero tra 1 e ${METCON_MAX_TOTAL_MOVEMENTS}.`,
    });
  } else if (movementsArray && movementsArray.length !== context.stationsCount) {
    diagnostics.push({
      code: 'invalid_movement_count',
      severity: 'error',
      field: 'movements',
      message: `movements.length (${movementsArray.length}) deve coincidere con stationsCount (${context.stationsCount}).`,
    });
  }

  if (movementsArray && movementsArray.length > METCON_MAX_TOTAL_MOVEMENTS) {
    diagnostics.push({
      code: 'invalid_movement_count',
      severity: 'error',
      field: 'movements',
      message: `Numero movimenti (${movementsArray.length}) superiore al massimo consentito (${METCON_MAX_TOTAL_MOVEMENTS}).`,
    });
  }

  if (context.athleticCapacity.status !== 'missing') {
    diagnostics.push({
      code: 'invalid_request_object',
      severity: 'error',
      field: 'athleticCapacity',
      message: 'athleticCapacity deve dichiarare esplicitamente status="missing" in M.PS-1.',
    });
  }

  if (context.effectiveIntensity.status === 'specified') {
    if (context.effectiveIntensity.level === null) {
      diagnostics.push({
        code: 'invalid_intensity',
        severity: 'error',
        field: 'effectiveIntensity',
        message: 'Intensità specified non può avere level=null.',
      });
    }
  } else if (
    context.effectiveIntensity.level !== null ||
    context.effectiveIntensity.operationalBaseline !== 'neutral_unspecified_baseline'
  ) {
    diagnostics.push({
      code: 'invalid_intensity',
      severity: 'error',
      field: 'effectiveIntensity',
      message: 'Intensità unspecified deve mantenere level=null e operationalBaseline esplicita.',
    });
  }

  if (context.timeWindow.format === 'amrap') {
    if (!isPositiveFiniteNumber(context.timeWindow.windowDurationSec)) {
      diagnostics.push({
        code: 'invalid_duration_min',
        severity: 'error',
        field: 'timeWindow.windowDurationSec',
        message: 'AMRAP richiede windowDurationSec finito > 0.',
      });
    }
  } else if (context.timeWindow.format === 'for_time') {
    if (!isPositiveFiniteNumber(context.timeWindow.timeCapSec)) {
      diagnostics.push({
        code: 'invalid_duration_min',
        severity: 'error',
        field: 'timeWindow.timeCapSec',
        message: 'FOR TIME richiede timeCapSec finito > 0.',
      });
    }
  } else if (context.timeWindow.format === 'emom') {
    if (!VALID_METCON_EMOM_MODES.has(context.timeWindow.emomMode)) {
      diagnostics.push({
        code: 'invalid_emom_mode',
        severity: 'error',
        field: 'timeWindow.emomMode',
        message: `Modalità EMOM non valida: "${String(context.timeWindow.emomMode)}".`,
      });
    }
    if (
      !isPositiveFiniteNumber(context.timeWindow.emomIntervalSec) ||
      !isPositiveFiniteNumber(context.timeWindow.totalDurationSec)
    ) {
      diagnostics.push({
        code: 'invalid_emom_interval_sec',
        severity: 'error',
        field: 'timeWindow',
        message: 'EMOM richiede emomIntervalSec e totalDurationSec finiti > 0.',
      });
    }
  } else if (context.timeWindow.format === 'interval') {
    if (
      context.timeWindow.desiredDurationSec !== null &&
      !isPositiveFiniteNumber(context.timeWindow.desiredDurationSec)
    ) {
      diagnostics.push({
        code: 'invalid_duration_min',
        severity: 'error',
        field: 'timeWindow.desiredDurationSec',
        message: 'INTERVAL desiredDurationSec deve essere null o finito > 0 (mai 0).',
      });
    }
    if (
      context.timeWindow.timeCapSec !== null &&
      !isPositiveFiniteNumber(context.timeWindow.timeCapSec)
    ) {
      diagnostics.push({
        code: 'invalid_duration_min',
        severity: 'error',
        field: 'timeWindow.timeCapSec',
        message: 'INTERVAL timeCapSec deve essere null o finito > 0 (mai 0).',
      });
    }
  }

  const seenVariantIds = new Set<string>();
  for (let i = 0; i < (movementsArray?.length ?? 0); i++) {
    const mov = movementsArray![i];
    const trimmedVariantId = typeof mov.variantId === 'string' ? mov.variantId.trim() : '';
    const trimmedName = typeof mov.name === 'string' ? mov.name.trim() : '';

    if (trimmedVariantId.length === 0) {
      diagnostics.push({
        code: 'invalid_request_object',
        severity: 'error',
        field: `movements[${i}].variantId`,
        message: `Movimento all'indice ${i} privo di variantId non vuoto.`,
      });
    } else if (seenVariantIds.has(trimmedVariantId)) {
      diagnostics.push({
        code: 'invalid_request_object',
        severity: 'error',
        field: `movements[${i}].variantId`,
        message: `variantId duplicato nella composizione: "${trimmedVariantId}".`,
      });
    } else {
      seenVariantIds.add(trimmedVariantId);
    }

    if (trimmedName.length === 0) {
      diagnostics.push({
        code: 'invalid_request_object',
        severity: 'error',
        field: `movements[${i}].name`,
        message: `Movimento all'indice ${i} ("${trimmedVariantId || 'senza id'}") privo di nome non vuoto.`,
      });
    }

    let validLaterality: MetconPrescriptionMovementDescriptor['laterality'];
    if (mov.laterality !== undefined) {
      if (!isValidMetconLaterality(mov.laterality)) {
        diagnostics.push({
          code: 'invalid_request_object',
          severity: 'error',
          field: `movements[${i}].laterality`,
          message: `Movimento "${trimmedName || i}": laterality non valida ("${String(mov.laterality)}").`,
        });
      } else {
        validLaterality = mov.laterality;
      }
    }

    if (!Array.isArray(mov.availablePrescriptions) || mov.availablePrescriptions.length === 0) {
      diagnostics.push({
        code: 'invalid_request_object',
        severity: 'error',
        field: `movements[${i}].availablePrescriptions`,
        message: `Movimento "${trimmedName || i}" privo di range di prescrizione validi.`,
      });
      continue;
    }

    const seenUnits = new Set<string>();
    for (let j = 0; j < mov.availablePrescriptions.length; j++) {
      const rx = mov.availablePrescriptions[j];
      const rxField = `movements[${i}].availablePrescriptions[${j}]`;

      if (!isPlainObject(rx)) {
        diagnostics.push({
          code: 'invalid_request_object',
          severity: 'error',
          field: rxField,
          message: `Movimento "${trimmedName || i}": range prescrizione [${j}] non valido.`,
        });
        continue;
      }

      const rawUnit = rx.unit;
      const rawMin = rx.min;
      const rawMax = rx.max;

      const isUnitValid =
        typeof rawUnit === 'string' &&
        VALID_METCON_PRESCRIPTION_UNIT_SET.has(rawUnit as MetconPrescriptionUnit);
      if (!isUnitValid) {
        diagnostics.push({
          code: 'invalid_request_object',
          severity: 'error',
          field: `${rxField}.unit`,
          message: `Movimento "${trimmedName || i}": unità prescrizione non riconosciuta ("${String(rawUnit)}").`,
        });
      } else if (seenUnits.has(rawUnit as MetconPrescriptionUnit)) {
        diagnostics.push({
          code: 'invalid_request_object',
          severity: 'error',
          field: `${rxField}.unit`,
          message: `Movimento "${trimmedName || i}": unità duplicata ("${String(rawUnit)}").`,
        });
      } else {
        seenUnits.add(rawUnit as MetconPrescriptionUnit);
      }

      const isMinValid = typeof rawMin === 'number' && Number.isFinite(rawMin) && rawMin > 0;
      if (!isMinValid) {
        diagnostics.push({
          code: 'invalid_request_object',
          severity: 'error',
          field: `${rxField}.min`,
          message: `Movimento "${trimmedName || i}": min deve essere numerico finito > 0 (ricevuto ${String(rawMin)}).`,
        });
      }

      const isMaxFinitePositive =
        typeof rawMax === 'number' && Number.isFinite(rawMax) && rawMax > 0;
      const isMaxValid = isMaxFinitePositive && (!isMinValid || rawMax >= (rawMin as number));
      if (!isMaxValid) {
        diagnostics.push({
          code: 'invalid_request_object',
          severity: 'error',
          field: `${rxField}.max`,
          message: `Movimento "${trimmedName || i}": max deve essere numerico finito >= min (ricevuto min=${String(rawMin)}, max=${String(rawMax)}).`,
        });
      }

      if (
        isUnitValid &&
        isMinValid &&
        isMaxValid &&
        requiresEvenRepCount(validLaterality, rawUnit as MetconPrescriptionUnit) &&
        getEvenIntegersInRange(rawMin as number, rawMax as number).length === 0
      ) {
        diagnostics.push({
          code: 'invalid_request_object',
          severity: 'error',
          field: rxField,
          message: `Movimento "${trimmedName || i}": nessun intero pari valido (>= 2) nel range [${String(rawMin)}, ${String(rawMax)}] per lateralità "${validLaterality}".`,
        });
      }
    }
  }

  if (diagnostics.some(d => d.severity === 'error')) {
    return {
      ok: false,
      value: null,
      diagnostics: deepFreeze(diagnostics),
    };
  }

  return {
    ok: true,
    value: deepFreeze(context),
    diagnostics: deepFreeze(diagnostics),
  };
}

/**
 * Pure constructor assembling a `MetconPrescriptionContext` from normalized request
 * and movement descriptors without duplicating request normalization or inventing missing fields (D2).
 */
export function buildMetconPrescriptionContext(params: {
  readonly request: NormalizedMetconGenerationRequest;
  readonly format: MetconPrescriptionFormat;
  readonly movements: readonly MetconPrescriptionMovementDescriptor[];
  readonly timeWindow: MetconPrescriptionTimeWindow;
  readonly intervalOptions?: MetconIntervalOptions | null;
  readonly resolvedConstraints?: Partial<MetconPrescriptionResolvedConstraints>;
}): MetconEngineResolution<MetconPrescriptionContext> {
  const { request, format, movements, timeWindow, intervalOptions = null, resolvedConstraints } =
    params;

  const profileRuleSet =
    request.profileId !== null
      ? CONDITIONING_PROFILE_REGISTRY[request.profileId]
      : null;

  const effectiveIntensity = resolveEffectiveIntensityState({
    intensity: request.intensity,
    source: request.intensitySource,
  });

  const context: MetconPrescriptionContext = {
    format,
    profileId: request.profileId,
    profileSource: request.profileSource,
    profileRuleSet,
    effectiveIntensity,
    userLevel: request.userLevel,
    userLevelSource: request.userLevelSource,
    athleticCapacity: MISSING_ATHLETIC_CAPACITY_DECLARATION,
    stationsCount: movements.length,
    movements: movements.map(mov => ({
      ...mov,
      secondaryPatterns: [...mov.secondaryPatterns],
      eligibilityRestrictions: [...mov.eligibilityRestrictions],
      ...(mov.allowedFormats ? { allowedFormats: [...mov.allowedFormats] } : {}),
      availablePrescriptions: mov.availablePrescriptions.map(rx => ({ ...rx })),
    })),
    timeWindow: { ...timeWindow },
    intervalOptions: format === 'interval' ? intervalOptions : null,
    resolvedConstraints: {
      mode: resolvedConstraints?.mode ?? request.mode,
      bodyweightOnly: resolvedConstraints?.bodyweightOnly ?? request.bodyweightOnly,
      allowConditional: resolvedConstraints?.allowConditional ?? request.allowConditional,
      excludeHighImpactPostFatigue:
        resolvedConstraints?.excludeHighImpactPostFatigue ??
        request.excludeHighImpactPostFatigue,
      declaredLimitations: resolvedConstraints?.declaredLimitations
        ? [...resolvedConstraints.declaredLimitations]
        : [...request.declaredLimitations],
      excludedRedundancyGroups: resolvedConstraints?.excludedRedundancyGroups
        ? [...resolvedConstraints.excludedRedundancyGroups]
        : [...request.excludedRedundancyGroups],
      ...(resolvedConstraints?.cardioPolicy !== undefined
        ? { cardioPolicy: resolvedConstraints.cardioPolicy }
        : {}),
    },
  };

  return validateMetconPrescriptionContext(context);
}

/**
 * Pure domain invariant checker for `MetconPrescriptionResult` (D3 / D5).
 * Verifies absence of zero-coercion for missing values, honest temporal evaluability,
 * and protocol-specific semantic boundaries.
 */
export function validateMetconPrescriptionResultInvariants(
  result: MetconPrescriptionResult,
  movements?: readonly MetconPrescriptionMovementDescriptor[]
): readonly string[] {
  const errors: string[] = [];

  if (!VALID_PRESCRIPTION_FORMAT_SET.has(result.format)) {
    errors.push(`Formato prescrizione non supportato: "${String(result.format)}".`);
  }

  const stationsArray = Array.isArray(result.stations) ? result.stations : null;
  const stationsCount = stationsArray ? stationsArray.length : 0;

  if (!stationsArray || stationsCount < 1 || stationsCount > METCON_MAX_TOTAL_MOVEMENTS) {
    errors.push(
      `stations.length (${stationsCount}) deve essere compreso tra 1 e ${METCON_MAX_TOTAL_MOVEMENTS}.`
    );
  }

  const budgetStationsCount = result.sharedStationBudget.stationsCount;
  if (
    !Number.isInteger(budgetStationsCount) ||
    budgetStationsCount < 1 ||
    budgetStationsCount > METCON_MAX_TOTAL_MOVEMENTS
  ) {
    errors.push(
      `sharedStationBudget.stationsCount (${String(budgetStationsCount)}) deve essere un intero tra 1 e ${METCON_MAX_TOTAL_MOVEMENTS}.`
    );
  } else if (stationsArray && stationsCount !== budgetStationsCount) {
    errors.push(
      `stations.length (${stationsCount}) non coerente con sharedStationBudget.stationsCount (${budgetStationsCount}).`
    );
  }

  if (movements !== undefined && stationsArray && movements.length !== stationsCount) {
    errors.push(
      `stations.length (${stationsCount}) non coerente con movements.length (${movements.length}).`
    );
  }

  if (result.roundsSemantics === 'not_applicable') {
    if (result.structuralRounds !== null) {
      errors.push('structuralRounds deve essere null quando roundsSemantics="not_applicable".');
    }
  } else if (
    result.structuralRounds === null ||
    !Number.isInteger(result.structuralRounds) ||
    result.structuralRounds < 1
  ) {
    errors.push(
      `structuralRounds (${String(result.structuralRounds)}) deve essere un intero >= 1 quando roundsSemantics="${result.roundsSemantics}".`
    );
  }

  if (result.format === 'amrap') {
    if (result.structuralRounds !== null) {
      errors.push('AMRAP non può prescrivere structuralRounds non-null.');
    }
    if (result.roundsSemantics !== 'not_applicable') {
      errors.push('AMRAP deve usare roundsSemantics="not_applicable".');
    }
  } else if (result.format === 'for_time') {
    const allowed =
      result.status === 'incompatible'
        ? result.roundsSemantics === 'target_rounds' || result.roundsSemantics === 'not_applicable'
        : result.roundsSemantics === 'target_rounds';
    if (!allowed) {
      errors.push(
        `FOR TIME non coerente con roundsSemantics="${result.roundsSemantics}" (status="${result.status}").`
      );
    }
  } else if (result.format === 'emom') {
    const allowed =
      result.status === 'incompatible'
        ? result.roundsSemantics === 'emom_rotations' ||
          result.roundsSemantics === 'emom_intervals' ||
          result.roundsSemantics === 'not_applicable'
        : result.roundsSemantics === 'emom_rotations' ||
          result.roundsSemantics === 'emom_intervals';
    if (!allowed) {
      errors.push(
        `EMOM non coerente con roundsSemantics="${result.roundsSemantics}" (status="${result.status}").`
      );
    }
  } else if (result.format === 'interval') {
    const allowed =
      result.status === 'incompatible'
        ? result.roundsSemantics === 'interval_rounds' || result.roundsSemantics === 'not_applicable'
        : result.roundsSemantics === 'interval_rounds';
    if (!allowed) {
      errors.push(
        `INTERVAL non coerente con roundsSemantics="${result.roundsSemantics}" (status="${result.status}").`
      );
    }
  }

  if (result.estimatedDurationSec !== null) {
    if (!isPositiveFiniteNumber(result.estimatedDurationSec)) {
      errors.push('estimatedDurationSec deve essere null oppure numero finito > 0.');
    } else if (result.temporalEvaluability !== 'evaluable') {
      errors.push(
        `estimatedDurationSec non può essere valorizzato con temporalEvaluability="${result.temporalEvaluability}".`
      );
    }
  }

  if (result.prescribedDurationSec !== null) {
    if (!isPositiveFiniteNumber(result.prescribedDurationSec)) {
      errors.push('prescribedDurationSec deve essere null oppure numero finito > 0.');
    } else if (result.temporalEvaluability !== 'evaluable') {
      errors.push(
        `prescribedDurationSec richiede temporalEvaluability="evaluable" (ricevuto "${result.temporalEvaluability}").`
      );
    }
  }

  if (
    result.sharedStationBudget.slotWindowSec !== null &&
    !isPositiveFiniteNumber(result.sharedStationBudget.slotWindowSec)
  ) {
    errors.push('sharedStationBudget.slotWindowSec deve essere null o finito > 0 (mai 0).');
  }

  if (
    result.sharedStationBudget.perStationNominalWindowSec !== null &&
    !isPositiveFiniteNumber(result.sharedStationBudget.perStationNominalWindowSec)
  ) {
    errors.push(
      'sharedStationBudget.perStationNominalWindowSec deve essere null o finito > 0 (mai 0).'
    );
  }

  const hasTimedStation = (stationsArray ?? []).some(st => st.chosenUnit === 'secondi');
  const hasNonTimedStation = (stationsArray ?? []).some(st => st.chosenUnit !== 'secondi');

  if (result.status !== 'incompatible') {
    if (result.temporalEvaluability === 'not_applicable') {
      errors.push(
        `Una prescrizione emessa (${result.status}) non può dichiarare temporalEvaluability="not_applicable".`
      );
    }
    if (hasNonTimedStation && result.temporalEvaluability === 'evaluable') {
      errors.push(
        'Una prescrizione con stazioni non temporizzate (rep/cal/m) non può dichiarare temporalEvaluability="evaluable".'
      );
    }
    if (!hasTimedStation && result.temporalEvaluability === 'partially_evaluable') {
      errors.push(
        'temporalEvaluability="partially_evaluable" richiede almeno una stazione con unità "secondi".'
      );
    }
    if (
      result.format === 'amrap' &&
      (result.temporalEvaluability === 'evaluable' ||
        result.temporalEvaluability === 'partially_evaluable')
    ) {
      errors.push(
        `AMRAP non può dichiarare temporalEvaluability="${result.temporalEvaluability}".`
      );
    }
    if (
      result.format === 'interval' &&
      hasTimedStation &&
      hasNonTimedStation &&
      result.temporalEvaluability !== 'partially_evaluable'
    ) {
      errors.push(
        'INTERVAL misto (secondi + non temporizzate) deve dichiarare temporalEvaluability="partially_evaluable".'
      );
    }
  } else if (
    result.temporalEvaluability === 'evaluable' ||
    result.temporalEvaluability === 'partially_evaluable'
  ) {
    errors.push(
      `Una prescrizione incompatibile non può dichiarare temporalEvaluability="${result.temporalEvaluability}".`
    );
  }

  if (result.sharedStationBudget.arithmeticVerificationKind === 'exact_seconds_sum') {
    if (stationsCount === 0 || hasNonTimedStation) {
      errors.push(
        'arithmeticVerificationKind="exact_seconds_sum" non consentito in presenza di stazioni non temporizzate (rep/cal/m).'
      );
    }
    if (result.format === 'amrap') {
      errors.push(
        'arithmeticVerificationKind="exact_seconds_sum" non consentito per il formato AMRAP.'
      );
    }
    if (result.status !== 'incompatible' && result.temporalEvaluability !== 'evaluable') {
      errors.push(
        `arithmeticVerificationKind="exact_seconds_sum" richiede temporalEvaluability="evaluable" (ricevuto "${result.temporalEvaluability}").`
      );
    }
  }

  const seenStationIndices = new Set<number>();
  for (let i = 0; i < stationsCount; i++) {
    const st = stationsArray![i];

    if (!Number.isInteger(st.stationIndex) || st.stationIndex < 0) {
      errors.push(
        `Stazione ${i} (${st.variantId}): stationIndex (${String(st.stationIndex)}) deve essere un intero >= 0.`
      );
    } else {
      if (seenStationIndices.has(st.stationIndex)) {
        errors.push(`stationIndex duplicato nelle stazioni prescritte: ${st.stationIndex}.`);
      } else {
        seenStationIndices.add(st.stationIndex);
      }
      if (st.stationIndex !== i) {
        errors.push(
          `Stazione ${i} (${st.variantId}): stationIndex (${st.stationIndex}) non coerente con l'ordine atteso (${i}).`
        );
      }
    }

    if (typeof st.variantId !== 'string' || st.variantId.trim().length === 0) {
      errors.push(`Stazione ${i}: variantId deve essere una stringa non vuota.`);
    }

    const hasValidUnit =
      typeof st.chosenUnit === 'string' && VALID_METCON_PRESCRIPTION_UNIT_SET.has(st.chosenUnit);
    if (!hasValidUnit) {
      errors.push(
        `Stazione ${i} (${st.variantId}): chosenUnit "${String(st.chosenUnit)}" non riconosciuta.`
      );
    }

    if (st.prescribedQuantity !== null) {
      if (!isPositiveFiniteNumber(st.prescribedQuantity)) {
        errors.push(
          `Stazione ${i} (${st.variantId}): prescribedQuantity deve essere null o > 0 (mai 0).`
        );
      } else if (st.chosenUnit === 'ripetizioni' && !Number.isInteger(st.prescribedQuantity)) {
        errors.push(
          `Stazione ${i} (${st.variantId}): prescribedQuantity in "ripetizioni" deve essere un intero (ricevuto ${st.prescribedQuantity}).`
        );
      }
    }

    if (st.allocatedWindowSec !== null) {
      if (!isPositiveFiniteNumber(st.allocatedWindowSec)) {
        errors.push(
          `Stazione ${i} (${st.variantId}): allocatedWindowSec deve essere null o > 0.`
        );
      } else if (st.chosenUnit !== 'secondi') {
        errors.push(
          `Stazione ${i} (${st.variantId}): allocatedWindowSec consentito solo per unità "secondi", non "${st.chosenUnit}".`
        );
      }
    }

    if (
      st.evenParityRequired &&
      st.prescribedQuantity !== null &&
      (!Number.isInteger(st.prescribedQuantity) ||
        st.prescribedQuantity < 2 ||
        st.prescribedQuantity % 2 !== 0)
    ) {
      errors.push(
        `Stazione ${i} (${st.variantId}): richiesta parità pari >= 2 ma prescribedQuantity=${st.prescribedQuantity}.`
      );
    }

    if (movements && movements[i]) {
      const desc = movements[i];
      if (st.variantId !== desc.variantId) {
        errors.push(
          `Stazione ${i}: variantId ("${st.variantId}") non corrisponde al movimento "${desc.variantId}".`
        );
      }

      const matchingRx = desc.availablePrescriptions.find(rx => rx.unit === st.chosenUnit);
      if (!matchingRx) {
        errors.push(
          `Stazione ${i} (${st.variantId}): unità "${st.chosenUnit}" non disponibile in availablePrescriptions di "${desc.name}".`
        );
      } else if (
        st.prescribedQuantity !== null &&
        isPositiveFiniteNumber(st.prescribedQuantity) &&
        (st.prescribedQuantity < matchingRx.min || st.prescribedQuantity > matchingRx.max)
      ) {
        errors.push(
          `Stazione ${i} (${st.variantId}): prescribedQuantity=${st.prescribedQuantity} fuori dal range [${matchingRx.min}, ${matchingRx.max}] per "${st.chosenUnit}".`
        );
      }

      const expectedParity = requiresEvenRepCount(desc.laterality, st.chosenUnit);
      if (expectedParity !== st.evenParityRequired) {
        errors.push(
          `Stazione ${i} (${st.variantId}): evenParityRequired (${st.evenParityRequired}) non coerente con laterality/unit (${expectedParity}).`
        );
      }

      if (
        hasValidUnit &&
        st.prescribedQuantity !== null &&
        isPositiveFiniteNumber(st.prescribedQuantity) &&
        !isPrescriptionParityValid(st.chosenUnit, st.prescribedQuantity, desc.laterality)
      ) {
        errors.push(
          `Stazione ${i} (${st.variantId}): prescribedQuantity=${st.prescribedQuantity} non rispetta parità/integrità per lateralità "${desc.laterality ?? 'unspecified'}".`
        );
      }
    }
  }

  return Object.freeze(errors);
}
