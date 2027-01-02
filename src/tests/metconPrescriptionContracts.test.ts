import { describe, expect, it } from 'vitest';
import type {
  ConditioningProfileId,
  MetconEffectiveIntensityState,
  MetconPrescriptionContext,
  MetconPrescriptionFormat,
  MetconPrescriptionMovementDescriptor,
  MetconPrescriptionResult,
  MetconPrescriptionTimeWindow,
} from '../types/metconEngine';
import type { MetconMovementItem, MetconPrescriptionUnit } from '../types/workout';
import {
  CONDITIONING_PROFILE_IDS,
  CONDITIONING_PROFILE_REGISTRY,
  METCON_MAX_TOTAL_MOVEMENTS,
  METCON_PRESCRIPTION_DIMENSION_CONTRACT,
  MISSING_ATHLETIC_CAPACITY_DECLARATION,
  normalizeMetconGenerationRequest,
  resolveEffectiveIntensityState,
} from '../utils/metconProfiles';
import {
  METCON_FORMAT_DOMAIN_POLICIES,
  METCON_PRESCRIPTION_FORMATS,
  METCON_PROFILE_FORMAT_PRESCRIPTION_MATRIX,
  UNSPECIFIED_PROFILE_FORMAT_BASELINE,
  buildMetconPrescriptionContext,
  getFormatDomainPolicy,
  getProfileFormatPrescriptionRule,
  validateMetconPrescriptionContext,
  validateMetconPrescriptionResultInvariants,
} from '../utils/metconPrescriptionSpec';
import { evaluateWorkRestCharacterFormatCoherence } from '../utils/metconTiming';
import {
  METCON_GENERATOR_RULES_VERSION,
  generateRandomMetcon,
} from '../utils/metconGenerator';
import { INITIAL_EXERCISE_VARIANTS } from '../data/defaultVariants';

function collectNumericLeafPaths(value: unknown, path = 'root'): string[] {
  if (typeof value === 'number') {
    return [path];
  }
  if (value === null || typeof value !== 'object') {
    return [];
  }
  const paths: string[] = [];
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    paths.push(...collectNumericLeafPaths(child, `${path}.${key}`));
  }
  return paths;
}

function makeMovementDescriptor(
  overrides: Partial<MetconPrescriptionMovementDescriptor> = {}
): MetconPrescriptionMovementDescriptor {
  return {
    variantId: overrides.variantId ?? 'kettlebell_swing',
    name: overrides.name ?? 'Kettlebell Swing',
    isCardio: overrides.isCardio ?? false,
    isBodyweight: overrides.isBodyweight ?? false,
    primaryPattern: overrides.primaryPattern ?? 'hinge',
    secondaryPatterns: overrides.secondaryPatterns ?? ['core_stability'],
    technicalComplexity: overrides.technicalComplexity ?? 'intermediate',
    jointImpact: overrides.jointImpact ?? 'low',
    lumbarLoad: overrides.lumbarLoad ?? 'moderate',
    axialLoad: overrides.axialLoad ?? 'low',
    loadMode: overrides.loadMode ?? 'optional',
    laterality: overrides.laterality ?? 'bilateral',
    eligibilityRestrictions: overrides.eligibilityRestrictions ?? [],
    ...(overrides.allowedFormats ? { allowedFormats: overrides.allowedFormats } : {}),
    availablePrescriptions: overrides.availablePrescriptions ?? [
      { unit: 'ripetizioni', min: 10, max: 20 },
    ],
  };
}

describe('M.PS-1 — METCON Prescription Domain Contracts & Profile × Format Specification', () => {
  it('1. preserva coerenza ed immutabilità dei 5 profili senza coefficienti numerici o W:R arbitrari', () => {
    const expectedProfiles: ConditioningProfileId[] = [
      'aerobic_endurance',
      'metabolic_threshold',
      'strength_endurance',
      'power_sprint',
      'low_impact_aerobic',
    ];
    expect(CONDITIONING_PROFILE_IDS).toEqual(expectedProfiles);
    expect(Object.isFrozen(METCON_PROFILE_FORMAT_PRESCRIPTION_MATRIX)).toBe(true);

    for (const profileId of expectedProfiles) {
      const profile = CONDITIONING_PROFILE_REGISTRY[profileId];
      expect(profile.preferredFormats).not.toContain('interval');

      for (const format of METCON_PRESCRIPTION_FORMATS) {
        const rule = getProfileFormatPrescriptionRule(profileId, format);
        expect(Object.isFrozen(rule)).toBe(true);
        expect(Object.isFrozen(rule.intensityDoseBands)).toBe(true);
        expect(Object.isFrozen(rule.engineLevers)).toBe(true);
        expect(Object.isFrozen(rule.formatConstraintNotes)).toBe(true);

        // Nessuna formula numerica, percentuale o W:R hardcoded nei contratti M.PS-1
        expect(collectNumericLeafPaths(rule)).toEqual([]);

        const expectedCoherence = evaluateWorkRestCharacterFormatCoherence(
          profile.workRestCharacter,
          format
        );
        expect(rule.coherenceStatus).toBe(expectedCoherence.compatibility);
        expect(rule.isCoherentCombination).toBe(expectedCoherence.compatibility === 'aligned');
        expect(rule.explicitUserOverrideAllowed).toBe(true);
      }
    }

    // power_sprint su formati continui segnala incompatibilità ma resta overrideabile
    expect(getProfileFormatPrescriptionRule('power_sprint', 'amrap').coherenceStatus).toBe(
      'incompatible'
    );
    expect(getProfileFormatPrescriptionRule('power_sprint', 'for_time').coherenceStatus).toBe(
      'incompatible'
    );
    expect(
      getProfileFormatPrescriptionRule('power_sprint', 'amrap').explicitUserOverrideAllowed
    ).toBe(true);

    // power_sprint con intensità 'peak' accorcia/esplode lo sforzo invece di gonfiare volume o durata
    expect(
      getProfileFormatPrescriptionRule('power_sprint', 'emom').intensityDoseBands.peak
    ).toBe('short_explosive');
    expect(
      getProfileFormatPrescriptionRule('power_sprint', 'interval').intensityDoseBands.peak
    ).toBe('short_explosive');
  });

  it('2. copre dichiarativamente tutti i 4 formati (amrap, for_time, emom, interval) in policy, matrice 5×4 e baseline nulla', () => {
    expect(METCON_PRESCRIPTION_FORMATS).toEqual(['amrap', 'for_time', 'emom', 'interval']);
    expect(Object.keys(METCON_FORMAT_DOMAIN_POLICIES)).toEqual([
      'amrap',
      'for_time',
      'emom',
      'interval',
    ]);
    expect(Object.keys(UNSPECIFIED_PROFILE_FORMAT_BASELINE)).toEqual([
      'amrap',
      'for_time',
      'emom',
      'interval',
    ]);

    const amrapPolicy = getFormatDomainPolicy('amrap');
    expect(amrapPolicy.prescribesTotalRoundsInAdvance).toBe(false);
    expect(amrapPolicy.treatsDurationInputAsUpperCap).toBe(false);

    const forTimePolicy = getFormatDomainPolicy('for_time');
    expect(forTimePolicy.prescribesTotalRoundsInAdvance).toBe(true);
    expect(forTimePolicy.treatsDurationInputAsUpperCap).toBe(true);

    const emomPolicy = getFormatDomainPolicy('emom');
    expect(emomPolicy.supportsCumulativeSlotSharing).toBe(true);

    const intervalPolicy = getFormatDomainPolicy('interval');
    expect(intervalPolicy.supportsExplicitStationRestStructure).toBe(true);

    let matrixCellCount = 0;
    for (const profileId of CONDITIONING_PROFILE_IDS) {
      for (const format of METCON_PRESCRIPTION_FORMATS) {
        const rule = METCON_PROFILE_FORMAT_PRESCRIPTION_MATRIX[profileId][format];
        expect(rule.profileId).toBe(profileId);
        expect(rule.format).toBe(format);
        matrixCellCount += 1;
      }
    }
    expect(matrixCellCount).toBe(20);

    for (const format of METCON_PRESCRIPTION_FORMATS) {
      const policy = getFormatDomainPolicy(format);
      expect(policy.coreResponsibilities.length).toBeGreaterThan(0);
      expect(policy.forbiddenShortcuts.length).toBeGreaterThan(0);

      const nullProfileRule = getProfileFormatPrescriptionRule(null, format);
      expect(nullProfileRule.profileId).toBeNull();
      expect(nullProfileRule.coherenceStatus).toBeNull();
      expect(nullProfileRule.isCoherentCombination).toBe(true);
      expect(nullProfileRule.explicitUserOverrideAllowed).toBe(true);
      expect(collectNumericLeafPaths(nullProfileRule)).toEqual([]);
    }
  });

  it('3. separa userLevel, profileId, intensity, dichiara athleticCapacity assente e non espone conditioningCapacity o carichi palestra', () => {
    expect(MISSING_ATHLETIC_CAPACITY_DECLARATION).toEqual({
      status: 'missing',
      inferredFromUserLevel: false,
      inferredFromBodyweightOrStrengthLogs: false,
      fallbackBaseline: 'conservative_neutral',
    });

    expect(METCON_PRESCRIPTION_DIMENSION_CONTRACT).toEqual({
      userLevelRole: 'technical_complexity_gate_and_execution_guardrail',
      profileRole: 'conditioning_stimulus_intent',
      intensityRole: 'operational_effort_modulation',
      athleticCapacity: MISSING_ATHLETIC_CAPACITY_DECLARATION,
    });

    const normalizedBeginner = normalizeMetconGenerationRequest({
      mode: 'standalone',
      userLevel: 'beginner',
      profileId: 'aerobic_endurance',
      intensity: 'controlled',
    });
    expect(normalizedBeginner.ok).toBe(true);
    if (!normalizedBeginner.ok || !normalizedBeginner.value) return;

    const normalizedAdvanced = normalizeMetconGenerationRequest({
      mode: 'standalone',
      userLevel: 'advanced',
      profileId: 'aerobic_endurance',
      intensity: 'controlled',
    });
    expect(normalizedAdvanced.ok).toBe(true);
    if (!normalizedAdvanced.ok || !normalizedAdvanced.value) return;

    const descriptor = makeMovementDescriptor();
    expect('weightKg' in descriptor).toBe(false);
    expect('suggestedStepKg' in descriptor).toBe(false);
    expect('conditioningCapacity' in normalizedBeginner.value).toBe(false);

    const ctxBeginnerRes = buildMetconPrescriptionContext({
      request: normalizedBeginner.value,
      format: 'amrap',
      movements: [descriptor],
      timeWindow: { format: 'amrap', windowDurationSec: 600 },
    });
    const ctxAdvancedRes = buildMetconPrescriptionContext({
      request: normalizedAdvanced.value,
      format: 'amrap',
      movements: [descriptor],
      timeWindow: { format: 'amrap', windowDurationSec: 600 },
    });

    expect(ctxBeginnerRes.ok).toBe(true);
    expect(ctxAdvancedRes.ok).toBe(true);
    if (!ctxBeginnerRes.ok || !ctxBeginnerRes.value || !ctxAdvancedRes.ok || !ctxAdvancedRes.value) {
      return;
    }

    expect('conditioningCapacity' in ctxBeginnerRes.value).toBe(false);
    expect(ctxBeginnerRes.value.userLevel).toBe('beginner');
    expect(ctxAdvancedRes.value.userLevel).toBe('advanced');
    // userLevel diverso non altera profileId, intensity né athleticCapacity
    expect(ctxBeginnerRes.value.profileId).toBe('aerobic_endurance');
    expect(ctxAdvancedRes.value.profileId).toBe('aerobic_endurance');
    expect(ctxBeginnerRes.value.effectiveIntensity).toEqual(ctxAdvancedRes.value.effectiveIntensity);
    expect(ctxBeginnerRes.value.athleticCapacity).toEqual(MISSING_ATHLETIC_CAPACITY_DECLARATION);
    expect(ctxAdvancedRes.value.athleticCapacity).toEqual(MISSING_ATHLETIC_CAPACITY_DECLARATION);

    // Forzare un athleticCapacity diverso da 'missing' viene rigettato dal validatore
    const forgedContext = {
      ...ctxBeginnerRes.value,
      athleticCapacity: {
        ...MISSING_ATHLETIC_CAPACITY_DECLARATION,
        status: 'present',
      },
    } as unknown as MetconPrescriptionContext;
    const forgedCheck = validateMetconPrescriptionContext(forgedContext);
    expect(forgedCheck.ok).toBe(false);
  });

  it('4. gestisce esplicitamente intensity null come baseline neutra distinta da challenging', () => {
    const unspecifiedNull = resolveEffectiveIntensityState(null);
    const unspecifiedUndef = resolveEffectiveIntensityState(undefined);
    const unspecifiedResolution = resolveEffectiveIntensityState({
      intensity: null,
      source: 'unspecified',
    });

    const expectedUnspecified: MetconEffectiveIntensityState = {
      status: 'unspecified',
      level: null,
      source: 'unspecified',
      operationalBaseline: 'neutral_unspecified_baseline',
      baselineKind: 'neutral_unspecified_baseline',
    };

    expect(unspecifiedNull).toEqual(expectedUnspecified);
    expect(unspecifiedUndef).toEqual(expectedUnspecified);
    expect(unspecifiedResolution).toEqual(expectedUnspecified);
    expect(Object.isFrozen(unspecifiedNull)).toBe(true);

    const challenging = resolveEffectiveIntensityState('challenging');
    expect(challenging).toEqual({
      status: 'specified',
      level: 'challenging',
      source: 'explicit_canonical',
      baselineKind: 'explicit',
    });
    expect(unspecifiedNull).not.toEqual(challenging);

    const legacyMapped = resolveEffectiveIntensityState({
      intensity: 'controlled',
      source: 'legacy_mapped',
    });
    expect(legacyMapped).toEqual({
      status: 'specified',
      level: 'controlled',
      source: 'legacy_mapped',
      baselineKind: 'explicit',
    });

    // Richiesta contestuale senza intensità mantiene effectiveIntensity unspecified
    const normalizedNoIntensity = normalizeMetconGenerationRequest({
      mode: 'planned',
    });
    expect(normalizedNoIntensity.ok).toBe(true);
    if (!normalizedNoIntensity.ok || !normalizedNoIntensity.value) return;
    expect(normalizedNoIntensity.value.intensity).toBeNull();

    const ctxRes = buildMetconPrescriptionContext({
      request: normalizedNoIntensity.value,
      format: 'for_time',
      movements: [makeMovementDescriptor()],
      timeWindow: { format: 'for_time', timeCapSec: 600 },
    });
    expect(ctxRes.ok).toBe(true);
    expect(ctxRes.value?.effectiveIntensity).toEqual(expectedUnspecified);
  });

  it('5. tipizza tutte le 4 unità di prescrizione (ripetizioni, secondi, calorie, metri) e verifica parità bilaterale/unilaterale', () => {
    const units: readonly MetconPrescriptionUnit[] = [
      'ripetizioni',
      'secondi',
      'calorie',
      'metri',
    ];

    const descriptors: MetconPrescriptionMovementDescriptor[] = [
      makeMovementDescriptor({
        variantId: 'unilateral_snatch',
        name: 'DB Snatch Alternato',
        laterality: 'alternating',
        availablePrescriptions: [{ unit: 'ripetizioni', min: 10, max: 20 }],
      }),
      makeMovementDescriptor({
        variantId: 'plank_hold',
        name: 'Plank Hold',
        isBodyweight: true,
        availablePrescriptions: [{ unit: 'secondi', min: 20, max: 45 }],
      }),
      makeMovementDescriptor({
        variantId: 'row_cal',
        name: 'Row Erg',
        isCardio: true,
        availablePrescriptions: [{ unit: 'calorie', min: 10, max: 20 }],
      }),
      makeMovementDescriptor({
        variantId: 'run_m',
        name: 'Run',
        isCardio: true,
        isBodyweight: true,
        availablePrescriptions: [{ unit: 'metri', min: 200, max: 400 }],
      }),
    ];

    expect(descriptors.map(d => d.availablePrescriptions[0].unit)).toEqual(units);

    const validResult: MetconPrescriptionResult = {
      status: 'prescribed',
      format: 'for_time',
      stations: [
        {
          stationIndex: 0,
          variantId: 'unilateral_snatch',
          chosenUnit: 'ripetizioni',
          prescribedQuantity: 12,
          evenParityRequired: true,
          appliedTechnicalGuardrail: false,
          stationShareScope: 'per_round_cycle',
          allocatedWindowSec: null,
        },
        {
          stationIndex: 1,
          variantId: 'plank_hold',
          chosenUnit: 'secondi',
          prescribedQuantity: 30,
          evenParityRequired: false,
          appliedTechnicalGuardrail: false,
          stationShareScope: 'per_round_cycle',
          allocatedWindowSec: 30,
        },
        {
          stationIndex: 2,
          variantId: 'row_cal',
          chosenUnit: 'calorie',
          prescribedQuantity: 15,
          evenParityRequired: false,
          appliedTechnicalGuardrail: false,
          stationShareScope: 'per_round_cycle',
          allocatedWindowSec: null,
        },
        {
          stationIndex: 3,
          variantId: 'run_m',
          chosenUnit: 'metri',
          prescribedQuantity: 200,
          evenParityRequired: false,
          appliedTechnicalGuardrail: false,
          stationShareScope: 'per_round_cycle',
          allocatedWindowSec: null,
        },
      ],
      structuralRounds: 3,
      roundsSemantics: 'target_rounds',
      sharedStationBudget: {
        model: 'cycle_per_round',
        stationsCount: 4,
        slotWindowSec: null,
        perStationNominalWindowSec: null,
        arithmeticVerificationKind: 'unverifiable_non_timed_units',
      },
      temporalEvaluability: 'not_evaluable',
      prescribedDurationSec: null,
      estimatedDurationSec: null,
      profileFormatCompatibility: 'aligned',
      compatibilityIssues: [],
      decisionSummary: 'Prescrizione valida su 4 unità miste.',
      rationale: ['Parità rispettata su movimento alternato.'],
    };

    expect(validateMetconPrescriptionResultInvariants(validResult, descriptors)).toEqual([]);

    // Quantità dispari su movimento alternato deve fallire l'invariante di parità
    const oddUnilateralResult: MetconPrescriptionResult = {
      ...validResult,
      stations: [
        { ...validResult.stations[0], prescribedQuantity: 11 },
        ...validResult.stations.slice(1),
      ],
    };
    const parityErrors = validateMetconPrescriptionResultInvariants(oddUnilateralResult, descriptors);
    expect(parityErrors.length).toBeGreaterThan(0);

    // Dichiarazione errata evenParityRequired=false su movimento alternating con ripetizioni
    const wrongParityFlag: MetconPrescriptionResult = {
      ...validResult,
      stations: [
        { ...validResult.stations[0], evenParityRequired: false },
        ...validResult.stations.slice(1),
      ],
    };
    expect(
      validateMetconPrescriptionResultInvariants(wrongParityFlag, descriptors).length
    ).toBeGreaterThan(0);
  });

  it('6. distingue prescrizione e valutabilità temporale (evaluable, partially_evaluable, not_evaluable, not_applicable)', () => {
    // a) Tutto in secondi in EMOM: evaluable consentito con prescribedDurationSec > 0
    const evaluableEmom: MetconPrescriptionResult = {
      status: 'prescribed',
      format: 'emom',
      stations: [
        {
          stationIndex: 0,
          variantId: 'plank_hold',
          chosenUnit: 'secondi',
          prescribedQuantity: 40,
          evenParityRequired: false,
          appliedTechnicalGuardrail: false,
          stationShareScope: 'independent_station',
          allocatedWindowSec: 40,
        },
      ],
      structuralRounds: 8,
      roundsSemantics: 'emom_intervals',
      sharedStationBudget: {
        model: 'independent_per_station',
        stationsCount: 1,
        slotWindowSec: 60,
        perStationNominalWindowSec: 60,
        arithmeticVerificationKind: 'exact_seconds_sum',
      },
      temporalEvaluability: 'evaluable',
      prescribedDurationSec: 480,
      estimatedDurationSec: null,
      profileFormatCompatibility: 'aligned',
      compatibilityIssues: [],
      decisionSummary: 'EMOM interamente temporizzato.',
      rationale: ['Somma in secondi verificata rispetto allo slot 60s.'],
    };
    expect(validateMetconPrescriptionResultInvariants(evaluableEmom)).toEqual([]);

    // b) Presenza di ripetizioni non può mai dichiarare temporalEvaluability="evaluable"
    const falsifiedEvaluable: MetconPrescriptionResult = {
      ...evaluableEmom,
      stations: [
        {
          ...evaluableEmom.stations[0],
          chosenUnit: 'ripetizioni',
          prescribedQuantity: 12,
          allocatedWindowSec: null,
        },
      ],
    };
    expect(validateMetconPrescriptionResultInvariants(falsifiedEvaluable).length).toBeGreaterThan(0);

    // c) INTERVAL misto (secondi + ripetizioni) richiede partially_evaluable
    const mixedIntervalValid: MetconPrescriptionResult = {
      status: 'prescribed',
      format: 'interval',
      stations: [
        {
          stationIndex: 0,
          variantId: 'plank_hold',
          chosenUnit: 'secondi',
          prescribedQuantity: 30,
          evenParityRequired: false,
          appliedTechnicalGuardrail: false,
          stationShareScope: 'interval_station',
          allocatedWindowSec: 30,
        },
        {
          stationIndex: 1,
          variantId: 'kb_swing',
          chosenUnit: 'ripetizioni',
          prescribedQuantity: 15,
          evenParityRequired: false,
          appliedTechnicalGuardrail: false,
          stationShareScope: 'interval_station',
          allocatedWindowSec: null,
        },
      ],
      structuralRounds: 4,
      roundsSemantics: 'interval_rounds',
      sharedStationBudget: {
        model: 'structured_interval_sequence',
        stationsCount: 2,
        slotWindowSec: null,
        perStationNominalWindowSec: null,
        arithmeticVerificationKind: 'unverifiable_non_timed_units',
      },
      temporalEvaluability: 'partially_evaluable',
      prescribedDurationSec: null,
      estimatedDurationSec: null,
      profileFormatCompatibility: 'partial_approximation',
      compatibilityIssues: [],
      decisionSummary: 'INTERVAL misto.',
      rationale: ['Parte duration e parte prescription non convertite artificialmente.'],
    };
    expect(validateMetconPrescriptionResultInvariants(mixedIntervalValid)).toEqual([]);

    const mixedIntervalMarkedNotEvaluable: MetconPrescriptionResult = {
      ...mixedIntervalValid,
      temporalEvaluability: 'not_evaluable',
    };
    expect(
      validateMetconPrescriptionResultInvariants(mixedIntervalMarkedNotEvaluable).length
    ).toBeGreaterThan(0);

    // d) AMRAP non può prescrivere structuralRounds non-null
    const invalidAmrapWithRounds: MetconPrescriptionResult = {
      ...mixedIntervalValid,
      format: 'amrap',
      structuralRounds: 4,
      roundsSemantics: 'target_rounds',
      temporalEvaluability: 'not_evaluable',
    };
    expect(
      validateMetconPrescriptionResultInvariants(invalidAmrapWithRounds).length
    ).toBeGreaterThan(0);
  });

  it('7. rappresenta vincoli e incompatibilità senza coercizioni a zero o stime numeriche inventate', () => {
    const reqRes = normalizeMetconGenerationRequest({
      mode: 'standalone',
      userLevel: 'intermediate',
      profileId: 'power_sprint',
      intensity: 'peak',
    });
    expect(reqRes.ok).toBe(true);
    if (!reqRes.ok || !reqRes.value) return;

    // Finestre temporali con 0 o incoerenza formato vengono rifiutate
    const zeroWindows: MetconPrescriptionTimeWindow[] = [
      { format: 'amrap', windowDurationSec: 0 },
      { format: 'for_time', timeCapSec: 0 },
      { format: 'emom', emomMode: 'alternating_station', emomIntervalSec: 0, totalDurationSec: 600 },
      { format: 'interval', desiredDurationSec: 0, timeCapSec: null },
      { format: 'interval', desiredDurationSec: null, timeCapSec: 0 },
    ];
    for (const tw of zeroWindows) {
      const invalidCtx = buildMetconPrescriptionContext({
        request: reqRes.value,
        format: tw.format,
        movements: [makeMovementDescriptor()],
        timeWindow: tw,
      });
      expect(invalidCtx.ok).toBe(false);
    }

    // Overflow stazioni > METCON_MAX_TOTAL_MOVEMENTS o 0 stazioni viene rifiutato
    const tooManyMovements = Array.from(
      { length: METCON_MAX_TOTAL_MOVEMENTS + 1 },
      (_, idx) => makeMovementDescriptor({ variantId: `m_${idx}`, name: `M ${idx}` })
    );
    expect(
      buildMetconPrescriptionContext({
        request: reqRes.value,
        format: 'amrap',
        movements: tooManyMovements,
        timeWindow: { format: 'amrap', windowDurationSec: 480 },
      }).ok
    ).toBe(false);
    expect(
      buildMetconPrescriptionContext({
        request: reqRes.value,
        format: 'amrap',
        movements: [],
        timeWindow: { format: 'amrap', windowDurationSec: 480 },
      }).ok
    ).toBe(false);

    // Risultato incompatibile valido: quantità null, durata null, temporalEvaluability='not_applicable'
    const validIncompatibleResult: MetconPrescriptionResult = {
      status: 'incompatible',
      format: 'amrap',
      stations: [
        {
          stationIndex: 0,
          variantId: 'snatch_heavy',
          chosenUnit: 'ripetizioni',
          prescribedQuantity: null,
          evenParityRequired: false,
          appliedTechnicalGuardrail: true,
          stationShareScope: 'independent_station',
          allocatedWindowSec: null,
        },
      ],
      structuralRounds: null,
      roundsSemantics: 'not_applicable',
      sharedStationBudget: {
        model: 'independent_per_station',
        stationsCount: 1,
        slotWindowSec: null,
        perStationNominalWindowSec: null,
        arithmeticVerificationKind: 'not_applicable',
      },
      temporalEvaluability: 'not_applicable',
      prescribedDurationSec: null,
      estimatedDurationSec: null,
      profileFormatCompatibility: 'incompatible',
      compatibilityIssues: [
        {
          code: 'no_valid_prescription_within_constraints',
          severity: 'incompatible',
          message: 'Nessuna prescrizione compatibile entro i vincoli dichiarati.',
          stationIndex: 0,
          variantId: 'snatch_heavy',
        },
      ],
      decisionSummary: 'Incompatibilità dichiarata senza stime numeriche o zeri fittizi.',
      rationale: ['Dati mancanti/incompatibili lasciati esplicitamente null.'],
    };
    expect(validateMetconPrescriptionResultInvariants(validIncompatibleResult)).toEqual([]);

    // Coercizioni a 0 o estimatedDurationSec valorizzato su not_evaluable devono essere rigettati
    const coercedToZeroResult: MetconPrescriptionResult = {
      ...validIncompatibleResult,
      stations: [{ ...validIncompatibleResult.stations[0], prescribedQuantity: 0 }],
      estimatedDurationSec: 0,
      sharedStationBudget: {
        ...validIncompatibleResult.sharedStationBudget,
        slotWindowSec: 0,
      },
    };
    expect(validateMetconPrescriptionResultInvariants(coercedToZeroResult).length).toBeGreaterThanOrEqual(
      3
    );

    const inventedEstimateResult: MetconPrescriptionResult = {
      ...validIncompatibleResult,
      status: 'prescribed',
      temporalEvaluability: 'not_evaluable',
      estimatedDurationSec: 360,
      stations: [{ ...validIncompatibleResult.stations[0], prescribedQuantity: 10 }],
    };
    expect(
      validateMetconPrescriptionResultInvariants(inventedEstimateResult).length
    ).toBeGreaterThan(0);

    // allocatedWindowSec non ammesso su unità non-'secondi'
    const invalidAllocatedWindow: MetconPrescriptionResult = {
      ...validIncompatibleResult,
      status: 'prescribed',
      temporalEvaluability: 'not_evaluable',
      stations: [
        {
          ...validIncompatibleResult.stations[0],
          chosenUnit: 'calorie',
          prescribedQuantity: 15,
          allocatedWindowSec: 45,
        },
      ],
    };
    expect(
      validateMetconPrescriptionResultInvariants(invalidAllocatedWindow).length
    ).toBeGreaterThan(0);
  });

  it('8. non altera contratti legacy (MetconMovementItem senza loadGuidance) né il determinismo corrente del generatore', () => {
    expect(METCON_GENERATOR_RULES_VERSION).toBe('2.3.0');

    const formats: readonly ('amrap' | 'for_time' | 'emom' | 'interval')[] = [
      'amrap',
      'for_time',
      'emom',
      'interval',
    ];

    const bodyweightInventory = {
      availabilityState: 'specified' as const,
      availableEquipment: [],
      availableEnvironment: [],
      presetId: 'custom' as const,
      isCustomized: true,
      updatedAt: 1000,
    };

    for (const preferredType of formats) {
      const seed = `mps1-regression-${preferredType}`;
      const generatorOptions = {
        preferredType,
        ...(preferredType === 'interval'
          ? { intervalOptions: { rounds: 3 } }
          : { durationMin: 8 }),
        seed,
        profileId: 'metabolic_threshold' as const,
        intensity: 'challenging' as const,
        bodyweightOnly: true,
        inventory: bodyweightInventory,
      };
      const runA = generateRandomMetcon(generatorOptions);
      const runB = generateRandomMetcon(generatorOptions);

      const { id: _idA, ...comparableA } = runA;
      const { id: _idB, ...comparableB } = runB;
      expect(comparableA).toEqual(comparableB);
      expect({ format: preferredType, status: runA.status, error: runA.error }).toEqual({
        format: preferredType,
        status: 'complete',
        error: undefined,
      });

      const movements: readonly MetconMovementItem[] = runA.allMovements;
      expect(movements.length).toBeGreaterThan(0);
      for (const mov of movements) {
        // loadGuidance è riservato a M.PS-4: non deve comparire nei contratti correnti
        expect('loadGuidance' in (mov as unknown as Record<string, unknown>)).toBe(false);
      }
    }
  });
});

describe('M.PS-1-R1 — Prescription Contract Validation Hardening', () => {
  function buildValidRequest() {
    const res = normalizeMetconGenerationRequest({
      mode: 'standalone',
      userLevel: 'intermediate',
      profileId: 'metabolic_threshold',
      intensity: 'challenging',
    });
    if (!res.ok || !res.value) {
      throw new Error('Impossibile costruire richiesta valida di test.');
    }
    return res.value;
  }

  function makeValidForTimeResult(
    overrides: Partial<MetconPrescriptionResult> = {}
  ): MetconPrescriptionResult {
    return {
      status: 'prescribed',
      format: 'for_time',
      stations: [
        {
          stationIndex: 0,
          variantId: 'kettlebell_swing',
          chosenUnit: 'ripetizioni',
          prescribedQuantity: 15,
          evenParityRequired: false,
          appliedTechnicalGuardrail: false,
          stationShareScope: 'per_round_cycle',
          allocatedWindowSec: null,
        },
        {
          stationIndex: 1,
          variantId: 'plank_hold',
          chosenUnit: 'secondi',
          prescribedQuantity: 30,
          evenParityRequired: false,
          appliedTechnicalGuardrail: false,
          stationShareScope: 'per_round_cycle',
          allocatedWindowSec: 30,
        },
      ],
      structuralRounds: 3,
      roundsSemantics: 'target_rounds',
      sharedStationBudget: {
        model: 'cycle_per_round',
        stationsCount: 2,
        slotWindowSec: null,
        perStationNominalWindowSec: null,
        arithmeticVerificationKind: 'unverifiable_non_timed_units',
      },
      temporalEvaluability: 'not_evaluable',
      prescribedDurationSec: null,
      estimatedDurationSec: null,
      profileFormatCompatibility: 'aligned',
      compatibilityIssues: [],
      decisionSummary: 'Prescrizione For Time di riferimento.',
      rationale: ['Test base M.PS-1-R1.'],
      ...overrides,
    };
  }

  it('1-3. respinge range con min > max, valori non finiti (NaN/Infinity) o min <= 0', () => {
    const request = buildValidRequest();

    const invalidRanges = [
      [{ unit: 'ripetizioni' as const, min: 20, max: 10 }],
      [{ unit: 'ripetizioni' as const, min: Number.NaN, max: 20 }],
      [{ unit: 'ripetizioni' as const, min: 10, max: Number.POSITIVE_INFINITY }],
      [{ unit: 'secondi' as const, min: Number.NEGATIVE_INFINITY, max: 30 }],
      [{ unit: 'calorie' as const, min: 0, max: 15 }],
      [{ unit: 'metri' as const, min: -100, max: 200 }],
    ];

    for (const availablePrescriptions of invalidRanges) {
      const res = buildMetconPrescriptionContext({
        request,
        format: 'amrap',
        movements: [makeMovementDescriptor({ availablePrescriptions })],
        timeWindow: { format: 'amrap', windowDurationSec: 480 },
      });
      expect(res.ok).toBe(false);
    }

    // Caso limite valido: min === max > 0 è consentito dal dominio (max >= min)
    const equalBoundsRes = buildMetconPrescriptionContext({
      request,
      format: 'amrap',
      movements: [
        makeMovementDescriptor({
          availablePrescriptions: [{ unit: 'ripetizioni', min: 10, max: 10 }],
        }),
      ],
      timeWindow: { format: 'amrap', windowDurationSec: 480 },
    });
    expect(equalBoundsRes.ok).toBe(true);
  });

  it('4. respinge unità duplicate nello stesso movimento e unità non riconosciute', () => {
    const request = buildValidRequest();

    const duplicateUnits = buildMetconPrescriptionContext({
      request,
      format: 'amrap',
      movements: [
        makeMovementDescriptor({
          availablePrescriptions: [
            { unit: 'ripetizioni', min: 8, max: 12 },
            { unit: 'ripetizioni', min: 14, max: 20 },
          ],
        }),
      ],
      timeWindow: { format: 'amrap', windowDurationSec: 480 },
    });
    expect(duplicateUnits.ok).toBe(false);

    const unknownUnit = buildMetconPrescriptionContext({
      request,
      format: 'amrap',
      movements: [
        makeMovementDescriptor({
          availablePrescriptions: [
            { unit: 'kg' as unknown as MetconPrescriptionUnit, min: 20, max: 40 },
          ],
        }),
      ],
      timeWindow: { format: 'amrap', windowDurationSec: 480 },
    });
    expect(unknownUnit.ok).toBe(false);
  });

  it('5-6. respinge variantId duplicati, variantId vuoto e nome movimento vuoto', () => {
    const request = buildValidRequest();

    const duplicateIds = buildMetconPrescriptionContext({
      request,
      format: 'for_time',
      movements: [
        makeMovementDescriptor({ variantId: 'kb_swing', name: 'KB Swing A' }),
        makeMovementDescriptor({ variantId: 'kb_swing', name: 'KB Swing B' }),
      ],
      timeWindow: { format: 'for_time', timeCapSec: 600 },
    });
    expect(duplicateIds.ok).toBe(false);

    const emptyVariantId = buildMetconPrescriptionContext({
      request,
      format: 'for_time',
      movements: [makeMovementDescriptor({ variantId: '   ', name: 'KB Swing' })],
      timeWindow: { format: 'for_time', timeCapSec: 600 },
    });
    expect(emptyVariantId.ok).toBe(false);

    const emptyName = buildMetconPrescriptionContext({
      request,
      format: 'for_time',
      movements: [makeMovementDescriptor({ variantId: 'kb_swing', name: '  ' })],
      timeWindow: { format: 'for_time', timeCapSec: 600 },
    });
    expect(emptyName.ok).toBe(false);
  });

  it('7. respinge range senza alcun intero pari valido quando la lateralità lo richiede', () => {
    const request = buildValidRequest();

    const noEvenUnilateral = buildMetconPrescriptionContext({
      request,
      format: 'amrap',
      movements: [
        makeMovementDescriptor({
          variantId: 'db_snatch_alt',
          laterality: 'alternating',
          availablePrescriptions: [{ unit: 'ripetizioni', min: 3, max: 3 }],
        }),
      ],
      timeWindow: { format: 'amrap', windowDurationSec: 480 },
    });
    expect(noEvenUnilateral.ok).toBe(false);

    const narrowOddUnilateral = buildMetconPrescriptionContext({
      request,
      format: 'amrap',
      movements: [
        makeMovementDescriptor({
          variantId: 'single_arm_press',
          laterality: 'unilateral',
          availablePrescriptions: [{ unit: 'ripetizioni', min: 1, max: 1 }],
        }),
      ],
      timeWindow: { format: 'amrap', windowDurationSec: 480 },
    });
    expect(narrowOddUnilateral.ok).toBe(false);

    // Un intervallo dispari su movimento bilaterale resta valido se contiene un numero positivo valido
    const oddBilateral = buildMetconPrescriptionContext({
      request,
      format: 'amrap',
      movements: [
        makeMovementDescriptor({
          variantId: 'pullup_strict',
          laterality: 'bilateral',
          availablePrescriptions: [{ unit: 'ripetizioni', min: 3, max: 3 }],
        }),
      ],
      timeWindow: { format: 'amrap', windowDurationSec: 480 },
    });
    expect(oddBilateral.ok).toBe(true);

    // Lateralità unilaterale con unità 'secondi' non richiede parità pari sulle reps
    const unilateralTimed = buildMetconPrescriptionContext({
      request,
      format: 'emom',
      movements: [
        makeMovementDescriptor({
          variantId: 'single_arm_carry',
          laterality: 'unilateral',
          availablePrescriptions: [{ unit: 'secondi', min: 15, max: 15 }],
        }),
      ],
      timeWindow: {
        format: 'emom',
        emomMode: 'alternating_station',
        emomIntervalSec: 60,
        totalDurationSec: 480,
      },
    });
    expect(unilateralTimed.ok).toBe(true);
  });

  it('8-9. respinge quantità fuori range, unità non disponibile nel movimento e variantId mismatch', () => {
    const descriptors: MetconPrescriptionMovementDescriptor[] = [
      makeMovementDescriptor({
        variantId: 'kettlebell_swing',
        name: 'Kettlebell Swing',
        availablePrescriptions: [{ unit: 'ripetizioni', min: 10, max: 20 }],
      }),
      makeMovementDescriptor({
        variantId: 'plank_hold',
        name: 'Plank Hold',
        isBodyweight: true,
        availablePrescriptions: [{ unit: 'secondi', min: 20, max: 45 }],
      }),
    ];

    expect(
      validateMetconPrescriptionResultInvariants(makeValidForTimeResult(), descriptors)
    ).toEqual([]);

    const baseStations = makeValidForTimeResult().stations;

    // 8a. Quantità sotto min
    const belowMin = makeValidForTimeResult({
      stations: [{ ...baseStations[0], prescribedQuantity: 8 }, baseStations[1]],
    });
    expect(
      validateMetconPrescriptionResultInvariants(belowMin, descriptors).length
    ).toBeGreaterThan(0);

    // 8b. Quantità sopra max
    const aboveMax = makeValidForTimeResult({
      stations: [
        baseStations[0],
        { ...baseStations[1], prescribedQuantity: 60, allocatedWindowSec: 60 },
      ],
    });
    expect(
      validateMetconPrescriptionResultInvariants(aboveMax, descriptors).length
    ).toBeGreaterThan(0);

    // 8c. Ripetizioni frazionarie
    const fractionalReps = makeValidForTimeResult({
      stations: [{ ...baseStations[0], prescribedQuantity: 12.5 }, baseStations[1]],
    });
    expect(
      validateMetconPrescriptionResultInvariants(fractionalReps, descriptors).length
    ).toBeGreaterThan(0);

    // 9. Unità non disponibile nel descrittore del movimento
    const unavailableUnit = makeValidForTimeResult({
      stations: [
        { ...baseStations[0], chosenUnit: 'calorie', prescribedQuantity: 15 },
        baseStations[1],
      ],
    });
    expect(
      validateMetconPrescriptionResultInvariants(unavailableUnit, descriptors).length
    ).toBeGreaterThan(0);

    // Corrispondenza variantId tra stazione e movimento
    const wrongVariant = makeValidForTimeResult({
      stations: [{ ...baseStations[0], variantId: 'other_exercise' }, baseStations[1]],
    });
    expect(
      validateMetconPrescriptionResultInvariants(wrongVariant, descriptors).length
    ).toBeGreaterThan(0);
  });

  it('10-11. respinge stationIndex duplicato/non valido/fuori ordine e incoerenza stazioni vs budget', () => {
    // 10a. stationIndex duplicato
    const duplicateIndex = makeValidForTimeResult({
      stations: [
        { ...makeValidForTimeResult().stations[0], stationIndex: 0 },
        { ...makeValidForTimeResult().stations[1], stationIndex: 0 },
      ],
    });
    expect(validateMetconPrescriptionResultInvariants(duplicateIndex).length).toBeGreaterThan(0);

    // 10b. stationIndex negativo / non intero
    const negativeIndex = makeValidForTimeResult({
      stations: [
        { ...makeValidForTimeResult().stations[0], stationIndex: -1 },
        { ...makeValidForTimeResult().stations[1], stationIndex: 1 },
      ],
    });
    expect(validateMetconPrescriptionResultInvariants(negativeIndex).length).toBeGreaterThan(0);

    const floatIndex = makeValidForTimeResult({
      stations: [
        { ...makeValidForTimeResult().stations[0], stationIndex: 0.5 },
        { ...makeValidForTimeResult().stations[1], stationIndex: 1 },
      ],
    });
    expect(validateMetconPrescriptionResultInvariants(floatIndex).length).toBeGreaterThan(0);

    // 10c. Ordine stationIndex invertito
    const outOfOrder = makeValidForTimeResult({
      stations: [
        { ...makeValidForTimeResult().stations[0], stationIndex: 1 },
        { ...makeValidForTimeResult().stations[1], stationIndex: 0 },
      ],
    });
    expect(validateMetconPrescriptionResultInvariants(outOfOrder).length).toBeGreaterThan(0);

    // 11. Incoerenza stations.length vs sharedStationBudget.stationsCount
    const budgetMismatch = makeValidForTimeResult({
      sharedStationBudget: {
        ...makeValidForTimeResult().sharedStationBudget,
        stationsCount: 3,
      },
    });
    expect(validateMetconPrescriptionResultInvariants(budgetMismatch).length).toBeGreaterThan(0);
  });

  it('12. respinge incoerenze tra formato, structuralRounds e roundsSemantics', () => {
    const forTimeWithEmomSemantics = makeValidForTimeResult({
      format: 'for_time',
      roundsSemantics: 'emom_intervals',
    });
    expect(
      validateMetconPrescriptionResultInvariants(forTimeWithEmomSemantics).length
    ).toBeGreaterThan(0);

    const emomWithTargetRounds = makeValidForTimeResult({
      format: 'emom',
      roundsSemantics: 'target_rounds',
    });
    expect(
      validateMetconPrescriptionResultInvariants(emomWithTargetRounds).length
    ).toBeGreaterThan(0);

    const intervalWithNotApplicableWhenPrescribed = makeValidForTimeResult({
      format: 'interval',
      structuralRounds: null,
      roundsSemantics: 'not_applicable',
      temporalEvaluability: 'partially_evaluable',
    });
    expect(
      validateMetconPrescriptionResultInvariants(intervalWithNotApplicableWhenPrescribed).length
    ).toBeGreaterThan(0);

    const targetRoundsWithNullCount = makeValidForTimeResult({
      format: 'for_time',
      structuralRounds: null,
      roundsSemantics: 'target_rounds',
    });
    expect(
      validateMetconPrescriptionResultInvariants(targetRoundsWithNullCount).length
    ).toBeGreaterThan(0);

    const nonIntegerRounds = makeValidForTimeResult({
      format: 'for_time',
      structuralRounds: 2.5,
      roundsSemantics: 'target_rounds',
    });
    expect(validateMetconPrescriptionResultInvariants(nonIntegerRounds).length).toBeGreaterThan(0);
  });

  it('13. respinge dichiarazioni temporali o arithmeticVerificationKind incompatibili con le unità e preserva i warning', () => {
    // 13a. exact_seconds_sum dichiarato in presenza di stazione in ripetizioni
    const falseArithmeticExact = makeValidForTimeResult({
      sharedStationBudget: {
        ...makeValidForTimeResult().sharedStationBudget,
        arithmeticVerificationKind: 'exact_seconds_sum',
      },
    });
    expect(
      validateMetconPrescriptionResultInvariants(falseArithmeticExact).length
    ).toBeGreaterThan(0);

    // 13b. partially_evaluable dichiarato con zero stazioni in secondi
    const falsePartialWithoutTimed = makeValidForTimeResult({
      format: 'interval',
      roundsSemantics: 'interval_rounds',
      temporalEvaluability: 'partially_evaluable',
      stations: [
        {
          stationIndex: 0,
          variantId: 'kettlebell_swing',
          chosenUnit: 'ripetizioni',
          prescribedQuantity: 15,
          evenParityRequired: false,
          appliedTechnicalGuardrail: false,
          stationShareScope: 'interval_station',
          allocatedWindowSec: null,
        },
        {
          stationIndex: 1,
          variantId: 'row_cal',
          chosenUnit: 'calorie',
          prescribedQuantity: 12,
          evenParityRequired: false,
          appliedTechnicalGuardrail: false,
          stationShareScope: 'interval_station',
          allocatedWindowSec: null,
        },
      ],
    });
    expect(
      validateMetconPrescriptionResultInvariants(falsePartialWithoutTimed).length
    ).toBeGreaterThan(0);

    // 13c. AMRAP con temporalEvaluability='evaluable' anche con sole stazioni in secondi
    const amrapClaimingEvaluable = makeValidForTimeResult({
      format: 'amrap',
      structuralRounds: null,
      roundsSemantics: 'not_applicable',
      temporalEvaluability: 'evaluable',
      prescribedDurationSec: 480,
      stations: [
        {
          stationIndex: 0,
          variantId: 'plank_hold',
          chosenUnit: 'secondi',
          prescribedQuantity: 30,
          evenParityRequired: false,
          appliedTechnicalGuardrail: false,
          stationShareScope: 'independent_station',
          allocatedWindowSec: 30,
        },
      ],
      sharedStationBudget: {
        model: 'independent_per_station',
        stationsCount: 1,
        slotWindowSec: null,
        perStationNominalWindowSec: null,
        arithmeticVerificationKind: 'exact_seconds_sum',
      },
    });
    expect(
      validateMetconPrescriptionResultInvariants(amrapClaimingEvaluable).length
    ).toBeGreaterThan(0);

    // 13d. status='prescribed' con temporalEvaluability='not_applicable'
    const prescribedNotApplicable = makeValidForTimeResult({
      temporalEvaluability: 'not_applicable',
    });
    expect(
      validateMetconPrescriptionResultInvariants(prescribedNotApplicable).length
    ).toBeGreaterThan(0);

    // Warning non promossi ad errori: status='prescribed_with_warnings' valido passa con 0 errori
    const validWarningResult = makeValidForTimeResult({
      status: 'prescribed_with_warnings',
      profileFormatCompatibility: 'soft_mismatch',
      compatibilityIssues: [
        {
          code: 'profile_format_mismatch_soft',
          severity: 'warning',
          message: 'Combinazione profilo/formato segnalata come soft_mismatch ma valida.',
        },
      ],
    });
    expect(validateMetconPrescriptionResultInvariants(validWarningResult)).toEqual([]);
  });

  it('accetta tutti i range reali validi del catalogo (INITIAL_EXERCISE_VARIANTS)', () => {
    const request = buildValidRequest();
    const catalogDescriptors: MetconPrescriptionMovementDescriptor[] = [];

    for (const variant of INITIAL_EXERCISE_VARIANTS) {
      const meta = variant.metconMetadata;
      if (!meta || !meta.prescriptions || meta.prescriptions.length === 0) continue;

      catalogDescriptors.push({
        variantId: variant.id,
        name: variant.name,
        isCardio: variant.primaryPattern === 'cyclic_cardio',
        isBodyweight: meta.loadMode === 'none',
        primaryPattern: variant.primaryPattern ?? 'squat',
        secondaryPatterns: variant.secondaryPatterns ?? [],
        technicalComplexity: meta.technicalComplexity,
        jointImpact: meta.jointImpact,
        lumbarLoad: meta.lumbarLoad,
        axialLoad: meta.axialLoad,
        loadMode: meta.loadMode ?? 'optional',
        ...(meta.laterality !== undefined ? { laterality: meta.laterality } : {}),
        eligibilityRestrictions: meta.eligibilityRestrictions ?? [],
        ...(meta.allowedFormats ? { allowedFormats: meta.allowedFormats } : {}),
        availablePrescriptions: meta.prescriptions,
      });
    }

    expect(catalogDescriptors.length).toBe(73);

    // Verifica in batch da <= METCON_MAX_TOTAL_MOVEMENTS stazioni per coprire il 100% del catalogo
    for (let offset = 0; offset < catalogDescriptors.length; offset += METCON_MAX_TOTAL_MOVEMENTS) {
      const batch = catalogDescriptors.slice(offset, offset + METCON_MAX_TOTAL_MOVEMENTS);
      const res = buildMetconPrescriptionContext({
        request,
        format: 'amrap',
        movements: batch,
        timeWindow: { format: 'amrap', windowDurationSec: 600 },
      });
      expect(res.ok).toBe(true);
      expect(res.diagnostics.filter(d => d.severity === 'error')).toEqual([]);
    }
  });
});

