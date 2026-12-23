import { describe, expect, it } from 'vitest';
import type {
  ContinuousTemporalFeasibilityReport,
  EmomTemporalFeasibilityReport,
  MetconProtocolProfileCoherenceReport
} from '../types/metconEngine';
import { createMetconInventoryFromPreset } from '../utils/metconInventory';
import {
  generateRandomMetcon,
  type GeneratedMetcon
} from '../utils/metconGenerator';
import {
  evaluateContinuousTemporalFeasibility,
  evaluateEmomTemporalFeasibility
} from '../utils/metconTiming';
import {
  areMetconGenerationOptionsSnapshotsEqual,
  createDefaultMetconUiOptions,
  createMetconGenerationOptionsSnapshot,
  extractMetconUiDiagnostics,
  formatGenerationOutcome,
  formatProfileSourcePresentation,
  formatUnsupportedProfileFormatsMessage,
  getModeAutomaticProfileHint,
  hasCustomMetconUiOptions,
  mapFallbackDiagnosticsToUi,
  mapProtocolCoherenceToUi,
  mapTemporalFeasibilityToUi,
  METCON_STALE_OPTIONS_MESSAGE,
  type MetconGenerationOptionsSnapshot
} from '../utils/metconUiOptions';

function deepFreeze<T>(value: T): T {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  Object.freeze(value);
  for (const key of Object.keys(value as Record<string, unknown>)) {
    deepFreeze((value as Record<string, unknown>)[key]);
  }
  return value;
}

function makeBaseGeneratedMetcon(overrides?: Partial<GeneratedMetcon>): GeneratedMetcon {
  return {
    id: 'metcon_mapper_test',
    title: 'Test METCON',
    type: 'amrap',
    durationMin: 12,
    timeCapSec: 720,
    functionalMovements: [],
    allMovements: [],
    instructions: 'Esegui il lavoro indicato.',
    status: 'complete',
    ...overrides
  };
}

function makeCoherenceReport(
  overrides?: Partial<MetconProtocolProfileCoherenceReport>
): MetconProtocolProfileCoherenceReport {
  return {
    profileId: 'aerobic_endurance',
    workRestCharacter: 'continuous_sustainable',
    selectedFormat: 'amrap',
    protocolFamily: 'continuous',
    compatibility: 'aligned',
    satisfiesWorkRestCharacter: true,
    isPreferredSupportedFormat: true,
    excludedUnsupportedPreferredFormats: [],
    engineCapabilityLimit: null,
    summary:
      'AMRAP supporta lavoro continuo e pacing sostenibile (continuous_sustainable).',
    rationale: [
      'AMRAP supporta lavoro continuo e pacing sostenibile (continuous_sustainable).'
    ],
    ...overrides
  };
}

function makeEmomTemporalReport(
  overrides?: Partial<EmomTemporalFeasibilityReport>
): EmomTemporalFeasibilityReport {
  return {
    protocolType: 'emom',
    status: 'evaluable',
    emomMode: 'all_movements',
    isModeLegacyFallback: false,
    intervalSec: 60,
    movementsCount: 3,
    targetRounds: 4,
    totalIntervals: 4,
    totalDurationSec: 240,
    availableWorkWindowSecPerMovement: 20,
    intervalAvailableWorkWindowSec: 60,
    intervalOccupiedWorkSec: 45,
    intervalResidualRestSec: 15,
    knownOccupiedWorkSecSum: 45,
    movements: [
      {
        index: 0,
        variantId: 'plank',
        name: 'Plank',
        prescriptionUnit: 'secondi',
        intervalSec: 60,
        availableWorkWindowSec: 20,
        occupiedWorkSec: 15,
        residualRestSec: 5,
        isWithinWindow: true,
        exceededBySec: null,
        evaluability: 'evaluable',
        note: 'Entro la finestra disponibile (15s / 20s).'
      },
      {
        index: 1,
        variantId: 'hollow_hold',
        name: 'Hollow Hold',
        prescriptionUnit: 'secondi',
        intervalSec: 60,
        availableWorkWindowSec: 20,
        occupiedWorkSec: 15,
        residualRestSec: 5,
        isWithinWindow: true,
        exceededBySec: null,
        evaluability: 'evaluable',
        note: 'Entro la finestra disponibile (15s / 20s).'
      },
      {
        index: 2,
        variantId: 'dead_bug_hold',
        name: 'Dead Bug Hold',
        prescriptionUnit: 'secondi',
        intervalSec: 60,
        availableWorkWindowSec: 20,
        occupiedWorkSec: 15,
        residualRestSec: 5,
        isWithinWindow: true,
        exceededBySec: null,
        evaluability: 'evaluable',
        note: 'Entro la finestra disponibile (15s / 20s).'
      }
    ],
    verifiedMovements: ['Plank', 'Hollow Hold', 'Dead Bug Hold'],
    missingTimeMovements: [],
    temporalViolations: [],
    missingData: [],
    hasHardViolations: false,
    isCertifiedFeasible: true,
    rationale: [
      'Griglia EMOM all_movements: 4 intervalli da 60s (durata totale 240s, finestra per movimento 20s).'
    ],
    ...overrides
  };
}

function makeContinuousTemporalReport(
  overrides?: Partial<ContinuousTemporalFeasibilityReport>
): ContinuousTemporalFeasibilityReport {
  return {
    protocolType: 'amrap',
    status: 'not_evaluable',
    durationMin: 12,
    timeCapSec: 720,
    temporalViolations: [],
    missingData: [
      'Durata effettiva per giro non nota a priori: la durata AMRAP definisce la finestra di lavoro continua, non il ritmo per giro.'
    ],
    hasHardViolations: false,
    isCertifiedFeasible: false,
    rationale: [
      "Protocollo continuo AMRAP (12', cap 720s): durata definisce la finestra continua; completamento per giro non valutabile senza tempi esecutivi."
    ],
    ...overrides
  };
}

describe('FASE M.4.3.3.5 — Mapper diagnostico METCON (metconUiOptions)', () => {
  it('1. mappa compatibilità aligned preservando semantica e assenza di token grezzi', () => {
    const gen = makeBaseGeneratedMetcon({
      profileId: 'aerobic_endurance',
      profileSource: 'explicit_user',
      protocolCoherence: makeCoherenceReport({
        compatibility: 'aligned',
        satisfiesWorkRestCharacter: true,
        rationale: [
          'AMRAP supporta lavoro continuo e pacing sostenibile (continuous_sustainable).',
          'Nota aggiuntiva di coerenza.'
        ]
      })
    });

    const diag = extractMetconUiDiagnostics(gen);
    expect(diag).not.toBeNull();
    expect(diag!.generationOutcome).toEqual({
      status: 'complete',
      isComplete: true,
      label: 'Proposta generata'
    });
    expect(diag!.protocolCoherence).not.toBeNull();
    expect(diag!.protocolCoherence!.compatibility).toBe('aligned');
    expect(diag!.protocolCoherence!.satisfiesWorkRestCharacter).toBe(true);
    expect(diag!.protocolCoherence!.tone).toBe('positive');
    expect(diag!.protocolCoherence!.displayTier).toBe('detail');
    expect(diag!.protocolCoherence!.selectedFormatLabel).toBe('AMRAP');
    expect(diag!.protocolCoherence!.protocolFamilyLabel).toBe('Continuo');
    expect(diag!.protocolCoherence!.workRestCharacterLabel).toBe('Continuo sostenibile');
    expect(diag!.protocolCoherence!.summary).not.toMatch(/continuous_sustainable/);
    expect(diag!.protocolCoherence!.sourceSummary).toContain('continuous_sustainable');
    // Il rationale non duplica il summary sorgente
    expect(diag!.protocolCoherence!.rationale).toEqual(['Nota aggiuntiva di coerenza.']);
    expect(diag!.engineCapabilityLimit).toBeNull();
  });

  it('2. mappa compatibilità soft_mismatch come warning secondario senza errore', () => {
    const gen = makeBaseGeneratedMetcon({
      type: 'for_time',
      profileId: 'aerobic_endurance',
      profileSource: 'explicit_user',
      protocolCoherence: makeCoherenceReport({
        selectedFormat: 'for_time',
        compatibility: 'soft_mismatch',
        satisfiesWorkRestCharacter: false,
        isPreferredSupportedFormat: false,
        summary:
          'For Time orienta al completamento rapido del task rispetto al carattere continuo sostenibile (continuous_sustainable).'
      })
    });

    const diag = extractMetconUiDiagnostics(gen)!;
    expect(diag.protocolCoherence!.compatibility).toBe('soft_mismatch');
    expect(diag.protocolCoherence!.tone).toBe('warning');
    expect(diag.protocolCoherence!.displayTier).toBe('secondary');
    expect(diag.protocolCoherence!.satisfiesWorkRestCharacter).toBe(false);
    expect(diag.protocolCoherence!.isPreferredSupportedFormat).toBe(false);
    expect(diag.protocolCoherence!.summary).not.toMatch(/continuous_sustainable/);
    expect(diag.protocolCoherence!.badgeLabel).toBe('Coerenza parziale');
  });

  it('3. mappa compatibilità partial_approximation e engineCapabilityLimit strutturato', () => {
    const rawLimit =
      'Il motore corrente non implementa ancora un protocollo intervallato dedicato workSec/restSec ad ampio recupero (né Tabata 20"/10" è alattacido): EMOM è la sola approssimazione intervallata disponibile ma non certifica recuperi alattacidi.';
    const gen = makeBaseGeneratedMetcon({
      type: 'emom',
      profileId: 'power_sprint',
      profileSource: 'explicit_user',
      protocolCoherence: makeCoherenceReport({
        profileId: 'power_sprint',
        workRestCharacter: 'short_burst_high_rest',
        selectedFormat: 'emom',
        protocolFamily: 'structured_interval',
        compatibility: 'partial_approximation',
        satisfiesWorkRestCharacter: false,
        engineCapabilityLimit: rawLimit,
        summary:
          'EMOM fornisce intervalli strutturati per power_sprint (short_burst_high_rest), ma senza protocollo work/rest dedicato non garantisce recuperi ad ampio respiro.'
      })
    });

    const diag = extractMetconUiDiagnostics(gen)!;
    expect(diag.protocolCoherence!.compatibility).toBe('partial_approximation');
    expect(diag.protocolCoherence!.tone).toBe('warning');
    expect(diag.protocolCoherence!.displayTier).toBe('secondary');
    expect(diag.protocolCoherence!.satisfiesWorkRestCharacter).toBe(false);
    expect(diag.protocolCoherence!.summary).not.toMatch(
      /short_burst_high_rest|power_sprint|workSec|alattacido/i
    );
    expect(diag.engineCapabilityLimit).not.toBeNull();
    expect(diag.engineCapabilityLimit).toEqual(diag.protocolCoherence!.engineCapabilityLimit);
    expect(diag.engineCapabilityLimit!.code).toBe('missing_work_rest_interval_protocol');
    expect(diag.engineCapabilityLimit!.message).not.toMatch(
      /workSec\/restSec|short_burst_high_rest|alattacido/i
    );
    expect(diag.engineCapabilityLimit!.sourceText).toBe(rawLimit);
  });

  it('4. mappa compatibilità incompatible come errore primario mantenendo isComplete vero', () => {
    const rawLimit =
      'Il motore corrente non dispone di un protocollo intervallato workSec/restSec per sforzi brevi ad ampio recupero (short_burst_high_rest): un formato continuo di 9–15 minuti non soddisfa lo stimolo esplosivo alattacido.';
    const gen = makeBaseGeneratedMetcon({
      type: 'for_time',
      profileId: 'power_sprint',
      profileSource: 'explicit_user',
      status: 'complete',
      protocolCoherence: makeCoherenceReport({
        profileId: 'power_sprint',
        workRestCharacter: 'short_burst_high_rest',
        selectedFormat: 'for_time',
        protocolFamily: 'continuous',
        compatibility: 'incompatible',
        satisfiesWorkRestCharacter: false,
        engineCapabilityLimit: rawLimit,
        summary:
          "Incompatibilità strutturale: il profilo power_sprint richiede sforzi brevi ad ampio recupero (short_burst_high_rest), mentre il formato continuo For Time 9–15' non prevede pause strutturate né recuperi ampi."
      })
    });

    const diag = extractMetconUiDiagnostics(gen)!;
    expect(diag.generationOutcome.isComplete).toBe(true);
    expect(diag.protocolCoherence!.compatibility).toBe('incompatible');
    expect(diag.protocolCoherence!.tone).toBe('error');
    expect(diag.protocolCoherence!.displayTier).toBe('primary');
    expect(diag.protocolCoherence!.badgeLabel).toBe('Formato incompatibile con lo stimolo');
    expect(diag.protocolCoherence!.summary).not.toMatch(/short_burst_high_rest|power_sprint/);
    expect(diag.engineCapabilityLimit!.code).toBe('missing_work_rest_interval_protocol');
    expect(diag.engineCapabilityLimit!.message).not.toMatch(
      /workSec\/restSec|short_burst_high_rest|alattacido/i
    );
  });

  it('5. gestisce protocolCoherence assente senza trasformarlo in aligned, errore o incompatibilità', () => {
    const gen = makeBaseGeneratedMetcon({
      profileId: null,
      profileSource: 'unspecified',
      protocolCoherence: undefined,
      temporalFeasibility: makeContinuousTemporalReport()
    });

    const diag = extractMetconUiDiagnostics(gen)!;
    expect(diag.profileId).toBeNull();
    expect(diag.profileSource).toBe('unspecified');
    expect(diag.protocolCoherence).toBeNull();
    expect(diag.engineCapabilityLimit).toBeNull();
    expect(diag.temporalFeasibility).not.toBeNull();
    expect(diag.temporalFeasibility!.hasHardViolations).toBe(false);
  });

  it('6. mappa temporalFeasibility EMOM evaluable senza violazioni senza claim fisiologici', () => {
    const diag = extractMetconUiDiagnostics(
      makeBaseGeneratedMetcon({
        type: 'emom',
        temporalFeasibility: makeEmomTemporalReport()
      })
    )!;

    const tf = diag.temporalFeasibility!;
    expect(tf.protocolType).toBe('emom');
    if (tf.protocolType !== 'emom') throw new Error('expected emom');
    expect(tf.status).toBe('evaluable');
    expect(tf.hasHardViolations).toBe(false);
    expect(tf.isCertifiedFeasible).toBe(true);
    expect(tf.semanticState).toBe('certified_window');
    expect(tf.tone).toBe('positive');
    expect(tf.displayTier).toBe('detail');
    expect(tf.summary).toMatch(/Non certifica l’adeguatezza fisiologica/i);
    expect(tf.intervalOccupiedWorkSec).toBe(45);
    expect(tf.intervalResidualRestSec).toBe(15);
    expect(tf.knownOccupiedWorkSecSum).toBe(45);
    expect(tf.evaluableMovementsCount).toBe(3);
    expect(tf.notEvaluableMovementsCount).toBe(0);
  });

  it('7. mappa temporalFeasibility EMOM evaluable con violazioni hard come errore primario', () => {
    const report = makeEmomTemporalReport({
      intervalOccupiedWorkSec: null,
      intervalResidualRestSec: null,
      knownOccupiedWorkSecSum: 63,
      hasHardViolations: true,
      isCertifiedFeasible: false,
      temporalViolations: [
        'Plank: 21s > 20s.',
        'Hollow Hold: 21s > 20s.',
        'Dead Bug Hold: 21s > 20s.',
        'Somma intervallo: 63s > 60s.'
      ]
    });

    const diag = extractMetconUiDiagnostics(
      makeBaseGeneratedMetcon({ type: 'emom', temporalFeasibility: report })
    )!;

    const tf = diag.temporalFeasibility!;
    expect(tf.status).toBe('evaluable');
    expect(tf.hasHardViolations).toBe(true);
    expect(tf.isCertifiedFeasible).toBe(false);
    expect(tf.semanticState).toBe('hard_violation');
    expect(tf.tone).toBe('error');
    expect(tf.displayTier).toBe('primary');
    expect(tf.temporalViolations).toHaveLength(4);
    expect(tf.summary).toContain('4 violazioni temporali');
    if (tf.protocolType === 'emom') {
      expect(tf.intervalOccupiedWorkSec).toBeNull();
      expect(tf.intervalResidualRestSec).toBeNull();
      expect(tf.knownOccupiedWorkSecSum).toBe(63);
    }
  });

  it('8. mappa temporalFeasibility partially_evaluable con tono neutro e mai come errore', () => {
    const report = makeEmomTemporalReport({
      status: 'partially_evaluable',
      intervalOccupiedWorkSec: null,
      intervalResidualRestSec: null,
      knownOccupiedWorkSecSum: 33,
      isCertifiedFeasible: false,
      hasHardViolations: false,
      movements: [
        {
          index: 0,
          variantId: 'plank',
          name: 'Plank',
          prescriptionUnit: 'secondi',
          intervalSec: 60,
          availableWorkWindowSec: 20,
          occupiedWorkSec: 15,
          residualRestSec: 5,
          isWithinWindow: true,
          exceededBySec: null,
          evaluability: 'evaluable',
          note: 'Entro la finestra disponibile (15s / 20s).'
        },
        {
          index: 1,
          variantId: 'wall_sit',
          name: 'Wall Sit',
          prescriptionUnit: 'secondi',
          intervalSec: 60,
          availableWorkWindowSec: 20,
          occupiedWorkSec: 18,
          residualRestSec: 2,
          isWithinWindow: true,
          exceededBySec: null,
          evaluability: 'evaluable',
          note: 'Entro la finestra disponibile (18s / 20s).'
        },
        {
          index: 2,
          variantId: 'air_squat',
          name: 'Air Squat',
          prescriptionUnit: 'ripetizioni',
          intervalSec: 60,
          availableWorkWindowSec: 20,
          occupiedWorkSec: null,
          residualRestSec: null,
          isWithinWindow: null,
          exceededBySec: null,
          evaluability: 'not_evaluable',
          note: 'Prescrizione in ripetizioni senza durata esplicita.'
        }
      ],
      verifiedMovements: ['Plank', 'Wall Sit'],
      missingTimeMovements: ['Air Squat']
    });

    const diag = extractMetconUiDiagnostics(
      makeBaseGeneratedMetcon({ type: 'emom', temporalFeasibility: report })
    )!;

    const tf = diag.temporalFeasibility!;
    expect(tf.protocolType).toBe('emom');
    if (tf.protocolType !== 'emom') throw new Error('expected emom');
    expect(tf.status).toBe('partially_evaluable');
    expect(tf.semanticState).toBe('partial');
    expect(tf.tone).toBe('neutral');
    expect(tf.displayTier).toBe('secondary');
    expect(tf.isCertifiedFeasible).toBe(false);
    expect(tf.hasHardViolations).toBe(false);
    expect(tf.evaluableMovementsCount).toBe(2);
    expect(tf.notEvaluableMovementsCount).toBe(1);
    expect(tf.summary).toContain('(2/3 movimenti)');
    expect(tf.knownOccupiedWorkSecSum).toBe(33);
    expect(tf.intervalOccupiedWorkSec).toBeNull();
    expect(tf.intervalResidualRestSec).toBeNull();
  });

  it('9. mappa temporalFeasibility not_evaluable su EMOM senza falso errore', () => {
    const report = makeEmomTemporalReport({
      status: 'not_evaluable',
      intervalOccupiedWorkSec: null,
      intervalResidualRestSec: null,
      knownOccupiedWorkSecSum: null,
      isCertifiedFeasible: false,
      hasHardViolations: false,
      movements: [
        {
          index: 0,
          variantId: 'push_up',
          name: 'Push-up',
          prescriptionUnit: 'ripetizioni',
          intervalSec: 60,
          availableWorkWindowSec: 60,
          occupiedWorkSec: null,
          residualRestSec: null,
          isWithinWindow: null,
          exceededBySec: null,
          evaluability: 'not_evaluable',
          note: 'Nessuna durata esplicita in secondi.'
        }
      ],
      movementsCount: 1,
      verifiedMovements: [],
      missingTimeMovements: ['Push-up']
    });

    const mapped = mapTemporalFeasibilityToUi(report)!;
    expect(mapped.status).toBe('not_evaluable');
    expect(mapped.semanticState).toBe('not_evaluated');
    expect(mapped.tone).toBe('neutral');
    expect(mapped.displayTier).toBe('secondary');
    expect(mapped.hasHardViolations).toBe(false);
    expect(mapped.isCertifiedFeasible).toBe(false);
  });

  it('10 & 11. preserva rigorosamente tutti i null e i dettagli dei singoli movimenti', () => {
    const report = makeEmomTemporalReport({
      status: 'partially_evaluable',
      intervalOccupiedWorkSec: null,
      intervalResidualRestSec: null,
      knownOccupiedWorkSecSum: null,
      movementsCount: 2,
      movements: [
        {
          index: 0,
          variantId: 'custom_hold',
          name: 'Custom Hold',
          prescriptionUnit: null,
          intervalSec: 60,
          availableWorkWindowSec: 30,
          occupiedWorkSec: null,
          residualRestSec: null,
          isWithinWindow: null,
          exceededBySec: null,
          evaluability: 'not_evaluable',
          note: 'Unità mancante.'
        },
        {
          index: 1,
          variantId: 'plank_zero',
          name: 'Plank',
          prescriptionUnit: 'secondi',
          intervalSec: 60,
          availableWorkWindowSec: 30,
          occupiedWorkSec: 30,
          residualRestSec: 0,
          isWithinWindow: true,
          exceededBySec: 0,
          evaluability: 'evaluable',
          note: 'Limite esatto della finestra (30s / 30s).'
        }
      ],
      verifiedMovements: ['Plank'],
      missingTimeMovements: ['Custom Hold'],
      isCertifiedFeasible: false
    });

    const mapped = mapTemporalFeasibilityToUi(report)!;
    if (mapped.protocolType !== 'emom') throw new Error('expected emom');

    expect(mapped.intervalOccupiedWorkSec).toBeNull();
    expect(mapped.intervalResidualRestSec).toBeNull();
    expect(mapped.knownOccupiedWorkSecSum).toBeNull();

    // Movimento non valutabile: null mai convertiti in 0 o false
    expect(mapped.movements[0]).toEqual({
      index: 0,
      variantId: 'custom_hold',
      name: 'Custom Hold',
      prescriptionUnit: null,
      intervalSec: 60,
      availableWorkWindowSec: 30,
      occupiedWorkSec: null,
      residualRestSec: null,
      isWithinWindow: null,
      exceededBySec: null,
      evaluability: 'not_evaluable',
      note: 'Unità mancante.'
    });

    // Movimento valutabile: zero esplicito preservato distintamente da null
    expect(mapped.movements[1].residualRestSec).toBe(0);
    expect(mapped.movements[1].exceededBySec).toBe(0);
    expect(mapped.movements[1].isWithinWindow).toBe(true);
    expect(mapped.movements[1].occupiedWorkSec).toBe(30);
  });

  it('12. Caso Power Sprint EMOM: coesistenza di partial_approximation e finestra temporale certificata', () => {
    const gen = makeBaseGeneratedMetcon({
      type: 'emom',
      profileId: 'power_sprint',
      profileSource: 'explicit_user',
      status: 'complete',
      protocolCoherence: makeCoherenceReport({
        profileId: 'power_sprint',
        workRestCharacter: 'short_burst_high_rest',
        selectedFormat: 'emom',
        protocolFamily: 'structured_interval',
        compatibility: 'partial_approximation',
        satisfiesWorkRestCharacter: false,
        engineCapabilityLimit:
          'Il motore corrente non implementa ancora un protocollo intervallato dedicato workSec/restSec ad ampio recupero.'
      }),
      temporalFeasibility: makeEmomTemporalReport({
        status: 'evaluable',
        hasHardViolations: false,
        isCertifiedFeasible: true
      })
    });

    const diag = extractMetconUiDiagnostics(gen)!;
    expect(diag.generationOutcome.isComplete).toBe(true);
    expect(diag.protocolCoherence!.compatibility).toBe('partial_approximation');
    expect(diag.protocolCoherence!.satisfiesWorkRestCharacter).toBe(false);
    expect(diag.engineCapabilityLimit).not.toBeNull();
    expect(diag.temporalFeasibility!.status).toBe('evaluable');
    expect(diag.temporalFeasibility!.isCertifiedFeasible).toBe(true);
    expect(diag.temporalFeasibility!.hasHardViolations).toBe(false);
    expect(diag.temporalFeasibility!.summary).toMatch(/Non certifica/i);
  });

  it('13. Caso reale Power Sprint con fallback For Time: complete + incompatible + limitazione motore', () => {
    const gen = generateRandomMetcon({
      mode: 'standalone',
      profileId: 'power_sprint',
      durationMin: 11,
      emomIntervalSec: 45,
      seed: 'mapper_power_sprint_fallback',
      inventory: createMetconInventoryFromPreset('full_gym')
    });

    expect(gen.status).toBe('complete');
    expect(gen.type).toBe('for_time');

    const diag = extractMetconUiDiagnostics(gen)!;
    expect(diag.generationOutcome.isComplete).toBe(true);
    expect(diag.profileId).toBe('power_sprint');
    expect(diag.profileSource).toBe('explicit_user');
    expect(diag.protocolCoherence!.compatibility).toBe('incompatible');
    expect(diag.protocolCoherence!.tone).toBe('error');
    expect(diag.protocolCoherence!.displayTier).toBe('primary');
    expect(diag.protocolCoherence!.satisfiesWorkRestCharacter).toBe(false);
    expect(diag.engineCapabilityLimit).not.toBeNull();
    expect(diag.engineCapabilityLimit!.code).toBe('missing_work_rest_interval_protocol');
    expect(diag.temporalFeasibility!.protocolType).toBe('for_time');
    expect(diag.temporalFeasibility!.status).toBe('not_evaluable');
    expect(diag.temporalFeasibility!.hasHardViolations).toBe(false);
    expect(diag.temporalFeasibility!.displayTier).toBe('detail');
    // Nessuna duplicazione tra reasons, summary e engineCapabilityLimit
    expect(diag.additionalNotes).not.toContain(gen.protocolCoherence!.summary);
    expect(diag.additionalNotes).not.toContain(
      gen.protocolCoherence!.engineCapabilityLimit!
    );
  });

  it('14. AMRAP e For Time: not_evaluable va nei dettagli e non è mai un errore temporale', () => {
    const amrapGen = generateRandomMetcon({
      mode: 'standalone',
      preferredType: 'amrap',
      durationMin: 12,
      seed: 'mapper_amrap',
      inventory: createMetconInventoryFromPreset('full_gym')
    });
    const forTimeGen = generateRandomMetcon({
      mode: 'standalone',
      preferredType: 'for_time',
      durationMin: 12,
      seed: 'mapper_for_time',
      inventory: createMetconInventoryFromPreset('full_gym')
    });

    const amrapDiag = extractMetconUiDiagnostics(amrapGen)!;
    const forTimeDiag = extractMetconUiDiagnostics(forTimeGen)!;

    for (const [diag, expectedType] of [
      [amrapDiag, 'amrap'],
      [forTimeDiag, 'for_time']
    ] as const) {
      const tf = diag.temporalFeasibility!;
      expect(tf.protocolType).toBe(expectedType);
      expect(tf.status).toBe('not_evaluable');
      expect(tf.hasHardViolations).toBe(false);
      expect(tf.isCertifiedFeasible).toBe(false);
      expect(tf.semanticState).toBe('not_evaluated');
      expect(tf.tone).toBe('neutral');
      expect(tf.displayTier).toBe('detail');
      expect(tf.badgeLabel).toBe('Tempi per movimento non valutati');
    }

    if (amrapDiag.temporalFeasibility?.protocolType === 'amrap') {
      expect(amrapDiag.temporalFeasibility.targetRounds).toBeNull();
    }
    if (forTimeDiag.temporalFeasibility?.protocolType === 'for_time') {
      expect(forTimeDiag.temporalFeasibility.targetRounds).toBe(forTimeGen.targetRounds);
    }
  });

  it('15. preserva diagnostiche e helper UI già esistenti', () => {
    const gen = makeBaseGeneratedMetcon({
      profileId: 'aerobic_endurance',
      profileSource: 'standalone_default',
      selectionDiagnostics: {
        filteredUnsupportedProfileFormats: ['rounds_cap']
      } as unknown as GeneratedMetcon['selectionDiagnostics']
    });

    const diag = extractMetconUiDiagnostics(gen)!;
    expect(diag.profileId).toBe('aerobic_endurance');
    expect(diag.profileSource).toBe('standalone_default');
    expect(diag.filteredUnsupportedProfileFormats).toEqual(['rounds_cap']);

    expect(formatProfileSourcePresentation(diag)).toMatchObject({
      badgeLabel: 'Profilo predefinito automatico',
      tone: 'default'
    });
    expect(
      formatUnsupportedProfileFormatsMessage(diag.filteredUnsupportedProfileFormats)
    ).toContain('Giri a tempo');
    expect(getModeAutomaticProfileHint('standalone')).toContain('Aerobic Endurance');

    const defaults = createDefaultMetconUiOptions();
    expect(hasCustomMetconUiOptions(defaults)).toBe(false);
    expect(
      hasCustomMetconUiOptions({ ...defaults, intensity: 'peak' })
    ).toBe(true);
  });

  it('16. deduplica reasons rispetto a summary, engineCapabilityLimit, profileSource, formati esclusi e fallback', () => {
    const summary =
      "Incompatibilità strutturale: il profilo power_sprint richiede sforzi brevi ad ampio recupero.";
    const limit = 'Il motore corrente non dispone di un protocollo dedicato.';
    const gen = makeBaseGeneratedMetcon({
      type: 'for_time',
      profileId: 'aerobic_endurance',
      profileSource: 'standalone_default',
      selectionDiagnostics: {
        filteredUnsupportedProfileFormats: ['rounds_cap']
      } as unknown as GeneratedMetcon['selectionDiagnostics'],
      protocolCoherence: makeCoherenceReport({
        profileId: 'aerobic_endurance',
        summary,
        engineCapabilityLimit: limit
      }),
      fallbackDiagnostics: {
        appliedLevel: 'level_1_count_reduction',
        attemptedLevels: ['level_1_count_reduction'],
        skippedLevels: [],
        records: [],
        countReduced: true,
        conditionalAdmittedByFallback: true,
        hardConstraintsPreserved: true,
        exhaustedAllPermittedLevels: false
      },
      reasons: [
        summary,
        limit,
        "Profilo applicato di default in modalità standalone (aerobic_endurance): nessun profilo esplicito specificato dall'utente.",
        'Coerenza formati profilo "aerobic_endurance": formati preferiti non supportati dal generatore corrente (rounds_cap) esclusi dalla selezione.',
        'Fallback D-06 Livello 1: ridotto il numero di movimenti funzionali da 3 a 2 mantenendo tutti i vincoli hard.',
        'Fallback D-06 Livello 2: ammessi candidati conditional compatibili con tutti i vincoli hard.',
        'Nessun esercizio cardio incluso nella composizione selezionata: generato METCON puramente funzionale.',
        'Nessun esercizio cardio incluso nella composizione selezionata: generato METCON puramente funzionale.'
      ]
    });

    const diag = extractMetconUiDiagnostics(gen)!;
    expect(diag.fallbackInfo).toMatchObject({
      appliedLevel: 'level_1_count_reduction',
      hasFallbackApplied: true,
      countReduced: true,
      conditionalAdmittedByFallback: true,
      hardConstraintsPreserved: true
    });
    expect(diag.fallbackInfo!.summary).toContain('riduzione movimenti da 3 a 2');
    expect(diag.additionalNotes).toEqual([
      'Nessun esercizio cardio incluso nella composizione selezionata: generato METCON puramente funzionale.'
    ]);
  });

  it('17. gestisce input incompleti, proprietà opzionali e violazioni anche con status not_evaluable', () => {
    // Oggetto complete privo di qualsiasi diagnostica -> null
    expect(extractMetconUiDiagnostics(makeBaseGeneratedMetcon())).toBeNull();

    // Stato non completo senza altri campi -> preserva esito non completato
    const failed = extractMetconUiDiagnostics(
      makeBaseGeneratedMetcon({ status: 'insufficient_candidates' })
    )!;
    expect(failed.generationOutcome).toEqual({
      status: 'insufficient_candidates',
      isComplete: false,
      label: 'Candidati insufficienti'
    });
    expect(failed.protocolCoherence).toBeNull();
    expect(failed.temporalFeasibility).toBeNull();
    expect(failed.engineCapabilityLimit).toBeNull();

    // Violazione temporale preservata anche se status === 'not_evaluable' e campi opzionali assenti
    const partialReport = {
      protocolType: 'emom',
      status: 'not_evaluable',
      hasHardViolations: true,
      isCertifiedFeasible: false,
      temporalViolations: ['Violazione stimata.']
    } as unknown as EmomTemporalFeasibilityReport;

    const mappedViolation = mapTemporalFeasibilityToUi(partialReport)!;
    expect(mappedViolation.hasHardViolations).toBe(true);
    expect(mappedViolation.semanticState).toBe('hard_violation');
    expect(mappedViolation.tone).toBe('error');
    expect(mappedViolation.displayTier).toBe('primary');
    expect(mappedViolation.temporalViolations).toEqual(['Violazione stimata.']);
    if (mappedViolation.protocolType === 'emom') {
      expect(mappedViolation.intervalSec).toBeNull();
      expect(mappedViolation.intervalOccupiedWorkSec).toBeNull();
      expect(mappedViolation.intervalResidualRestSec).toBeNull();
      expect(mappedViolation.movements).toEqual([]);
    }

    expect(formatGenerationOutcome('invalid_options').isComplete).toBe(false);
    expect(mapProtocolCoherenceToUi(undefined)).toBeNull();
    expect(mapTemporalFeasibilityToUi(undefined)).toBeNull();
    expect(mapFallbackDiagnosticsToUi(undefined)).toBeNull();
  });

  it('18. funzione pura: nessuna mutazione dell’input deep-frozen e copie difensive degli array', () => {
    const frozen = deepFreeze(
      makeBaseGeneratedMetcon({
        type: 'emom',
        profileId: 'power_sprint',
        profileSource: 'explicit_user',
        selectionDiagnostics: {
          filteredUnsupportedProfileFormats: ['tabata']
        } as unknown as GeneratedMetcon['selectionDiagnostics'],
        protocolCoherence: makeCoherenceReport({
          profileId: 'power_sprint',
          workRestCharacter: 'short_burst_high_rest',
          selectedFormat: 'emom',
          protocolFamily: 'structured_interval',
          compatibility: 'partial_approximation',
          satisfiesWorkRestCharacter: false,
          excludedUnsupportedPreferredFormats: ['tabata'],
          engineCapabilityLimit: 'Limite test.'
        }),
        temporalFeasibility: makeEmomTemporalReport(),
        reasons: ['Nota libera unica.']
      })
    );

    const snapshotBefore = JSON.stringify(frozen);
    const diag = extractMetconUiDiagnostics(frozen)!;

    expect(JSON.stringify(frozen)).toBe(snapshotBefore);
    expect(diag.filteredUnsupportedProfileFormats).not.toBe(
      frozen.selectionDiagnostics!.filteredUnsupportedProfileFormats
    );
    expect(diag.additionalNotes).not.toBe(frozen.reasons);
    expect(diag.protocolCoherence!.excludedUnsupportedPreferredFormats).not.toBe(
      frozen.protocolCoherence!.excludedUnsupportedPreferredFormats
    );
    if (diag.temporalFeasibility?.protocolType === 'emom') {
      expect(diag.temporalFeasibility.movements).not.toBe(
        (frozen.temporalFeasibility as EmomTemporalFeasibilityReport).movements
      );
    }
  });

  it('19 (R1). verifica invariante reale del motore: status evaluable senza violazioni implica sempre isCertifiedFeasible === true (boolean non nullable)', () => {
    const reports = [
      // EMOM con timing invalido
      evaluateEmomTemporalFeasibility({
        movements: [
          { variantId: 'plank', name: 'Plank', repsOrDist: '30 sec', prescriptionUnit: 'secondi' }
        ],
        targetRounds: 3,
        emomIntervalSec: 0,
        emomMode: 'all_movements'
      }),
      // EMOM con lista movimenti vuota
      evaluateEmomTemporalFeasibility({
        movements: [],
        targetRounds: 3,
        emomIntervalSec: 60,
        emomMode: 'all_movements'
      }),
      // EMOM evaluable senza violazioni
      evaluateEmomTemporalFeasibility({
        movements: [
          { variantId: 'plank', name: 'Plank', repsOrDist: '20 sec', prescriptionUnit: 'secondi' },
          { variantId: 'hollow', name: 'Hollow', repsOrDist: '20 sec', prescriptionUnit: 'secondi' }
        ],
        targetRounds: 3,
        emomIntervalSec: 60,
        emomMode: 'all_movements'
      }),
      // EMOM evaluable con violazioni hard
      evaluateEmomTemporalFeasibility({
        movements: [
          { variantId: 'plank', name: 'Plank', repsOrDist: '35 sec', prescriptionUnit: 'secondi' },
          { variantId: 'hollow', name: 'Hollow', repsOrDist: '35 sec', prescriptionUnit: 'secondi' }
        ],
        targetRounds: 3,
        emomIntervalSec: 60,
        emomMode: 'all_movements'
      }),
      // EMOM partially_evaluable senza violazioni
      evaluateEmomTemporalFeasibility({
        movements: [
          { variantId: 'plank', name: 'Plank', repsOrDist: '20 sec', prescriptionUnit: 'secondi' },
          { variantId: 'squat', name: 'Air Squat', repsOrDist: '10 rip', prescriptionUnit: 'ripetizioni' }
        ],
        targetRounds: 3,
        emomIntervalSec: 60,
        emomMode: 'all_movements'
      }),
      // EMOM not_evaluable senza violazioni
      evaluateEmomTemporalFeasibility({
        movements: [
          { variantId: 'squat', name: 'Air Squat', repsOrDist: '10 rip', prescriptionUnit: 'ripetizioni' }
        ],
        targetRounds: 3,
        emomIntervalSec: 60,
        emomMode: 'alternating_station'
      }),
      // Protocolli continui AMRAP e For Time
      evaluateContinuousTemporalFeasibility({
        type: 'amrap',
        durationMin: 12,
        timeCapSec: 720,
        movements: [
          { variantId: 'squat', name: 'Air Squat', repsOrDist: '10 rip', prescriptionUnit: 'ripetizioni' }
        ]
      }),
      evaluateContinuousTemporalFeasibility({
        type: 'for_time',
        durationMin: 12,
        timeCapSec: 720,
        targetRounds: 4,
        movements: [
          { variantId: 'squat', name: 'Air Squat', repsOrDist: '10 rip', prescriptionUnit: 'ripetizioni' }
        ]
      })
    ];

    for (const report of reports) {
      expect(typeof report.hasHardViolations).toBe('boolean');
      expect(typeof report.isCertifiedFeasible).toBe('boolean');
      expect(report.isCertifiedFeasible).toBe(
        report.status === 'evaluable' && !report.hasHardViolations
      );
    }

    // Conferma esplicita dei singoli casi notevoli
    expect(reports[0]).toMatchObject({
      status: 'not_evaluable',
      hasHardViolations: true,
      isCertifiedFeasible: false
    });
    expect(reports[1]).toMatchObject({
      status: 'not_evaluable',
      hasHardViolations: true,
      isCertifiedFeasible: false
    });
    expect(reports[2]).toMatchObject({
      status: 'evaluable',
      hasHardViolations: false,
      isCertifiedFeasible: true
    });
    expect(reports[3]).toMatchObject({
      status: 'evaluable',
      hasHardViolations: true,
      isCertifiedFeasible: false
    });
    expect(reports[4]).toMatchObject({
      status: 'partially_evaluable',
      hasHardViolations: false,
      isCertifiedFeasible: false
    });
    expect(reports[5]).toMatchObject({
      status: 'not_evaluable',
      hasHardViolations: false,
      isCertifiedFeasible: false
    });
    expect(reports[6]).toMatchObject({
      status: 'not_evaluable',
      hasHardViolations: false,
      isCertifiedFeasible: false
    });
    expect(reports[7]).toMatchObject({
      status: 'not_evaluable',
      hasHardViolations: false,
      isCertifiedFeasible: false
    });
  });

  it('20 (R1). comportamento difensivo su input sintetico fuori contratto (evaluable, no violazioni, isCertifiedFeasible false o null): tono neutro senza certificazione né errore', () => {
    const withFalse = mapTemporalFeasibilityToUi(
      makeEmomTemporalReport({
        status: 'evaluable',
        hasHardViolations: false,
        isCertifiedFeasible: false
      })
    )!;

    const withNull = mapTemporalFeasibilityToUi(
      makeEmomTemporalReport({
        status: 'evaluable',
        hasHardViolations: false,
        isCertifiedFeasible: null as unknown as boolean
      })
    )!;

    for (const mapped of [withFalse, withNull]) {
      expect(mapped.status).toBe('evaluable');
      expect(mapped.hasHardViolations).toBe(false);
      expect(mapped.isCertifiedFeasible).toBe(false);
      expect(mapped.semanticState).toBe('not_evaluated');
      expect(mapped.tone).toBe('neutral');
      expect(mapped.displayTier).toBe('secondary');
      expect(mapped.badgeLabel).toBe('Fattibilità temporale non certificata');
      expect(mapped.summary).toBe(
        'I tempi dei movimenti sono valutabili, ma la fattibilità temporale non risulta certificata.'
      );
      expect(mapped.summary).not.toMatch(/violazione|errore|verificata/i);
    }

    // Verifica preservazione null vs false vs 0 nei campi opzionali/nullable EMOM
    const nullableCheck = mapTemporalFeasibilityToUi({
      ...makeEmomTemporalReport({
        status: 'partially_evaluable',
        hasHardViolations: false,
        isCertifiedFeasible: false,
        intervalOccupiedWorkSec: null,
        intervalResidualRestSec: null,
        knownOccupiedWorkSecSum: null
      }),
      emomMode: undefined as unknown as EmomTemporalFeasibilityReport['emomMode'],
      isModeLegacyFallback: undefined as unknown as boolean,
      movements: [
        {
          index: 0,
          variantId: 'm_false',
          name: 'M False',
          prescriptionUnit: 'secondi',
          intervalSec: 60,
          availableWorkWindowSec: 20,
          occupiedWorkSec: 25,
          residualRestSec: null,
          isWithinWindow: false,
          exceededBySec: 5,
          evaluability: 'evaluable',
          note: 'Oltre finestra.'
        },
        {
          index: 1,
          variantId: 'm_null',
          name: 'M Null',
          prescriptionUnit: null,
          intervalSec: 60,
          availableWorkWindowSec: 20,
          occupiedWorkSec: null,
          residualRestSec: null,
          isWithinWindow: null,
          exceededBySec: null,
          evaluability: 'not_evaluable',
          note: 'Non valutabile.'
        }
      ]
    })!;

    if (nullableCheck.protocolType !== 'emom') throw new Error('expected emom');
    expect(nullableCheck.emomMode).toBeNull();
    expect(nullableCheck.isModeLegacyFallback).toBeNull();
    expect(nullableCheck.movements[0].isWithinWindow).toBe(false);
    expect(nullableCheck.movements[1].isWithinWindow).toBeNull();
    expect(nullableCheck.movements[0].residualRestSec).toBeNull();
    expect(nullableCheck.movements[1].occupiedWorkSec).toBeNull();
  });
});

describe('FASE M.4.3.3.7-B1 — Shared Snapshot Contract & D3 Message', () => {
  it('espone la costante condivisa D3 con il testo esatto approvato', () => {
    expect(METCON_STALE_OPTIONS_MESSAGE).toBe(
      'La proposta visualizzata è stata generata con impostazioni precedenti.'
    );
  });

  it('riconosce snapshot identici e restituisce snapshot immutabile con tutte le 7 chiavi esplicite', () => {
    const base = createMetconGenerationOptionsSnapshot({
      profileId: 'aerobic_endurance',
      intensity: 'controlled',
      userLevel: 'intermediate',
      durationFilter: 12,
      functionalCountFilter: 3,
      typeFilter: 'amrap',
      bodyweightOnlyFilter: false
    });
    const same = createMetconGenerationOptionsSnapshot({
      profileId: 'aerobic_endurance',
      intensity: 'controlled',
      userLevel: 'intermediate',
      durationFilter: 12,
      functionalCountFilter: 3,
      typeFilter: 'amrap',
      bodyweightOnlyFilter: false
    });

    expect(Object.isFrozen(base)).toBe(true);
    expect(Object.keys(base).sort()).toEqual([
      'bodyweightOnlyFilter',
      'durationFilter',
      'functionalCountFilter',
      'intensity',
      'profileId',
      'typeFilter',
      'userLevel'
    ]);
    expect(areMetconGenerationOptionsSnapshotsEqual(base, same)).toBe(true);
  });

  it('rileva la variazione individuale di ciascuna delle 7 opzioni', () => {
    const base = createMetconGenerationOptionsSnapshot({
      profileId: 'aerobic_endurance',
      intensity: 'controlled',
      userLevel: 'intermediate',
      durationFilter: 12,
      functionalCountFilter: 3,
      typeFilter: 'amrap',
      bodyweightOnlyFilter: false
    });

    const variants: MetconGenerationOptionsSnapshot[] = [
      createMetconGenerationOptionsSnapshot({ ...base, profileId: 'power_sprint' }),
      createMetconGenerationOptionsSnapshot({ ...base, intensity: 'peak' }),
      createMetconGenerationOptionsSnapshot({ ...base, userLevel: 'advanced' }),
      createMetconGenerationOptionsSnapshot({ ...base, durationFilter: 15 }),
      createMetconGenerationOptionsSnapshot({ ...base, durationFilter: 'random' }),
      createMetconGenerationOptionsSnapshot({ ...base, functionalCountFilter: 2 }),
      createMetconGenerationOptionsSnapshot({ ...base, functionalCountFilter: 'random' }),
      createMetconGenerationOptionsSnapshot({ ...base, typeFilter: 'emom' }),
      createMetconGenerationOptionsSnapshot({ ...base, typeFilter: 'random' }),
      createMetconGenerationOptionsSnapshot({ ...base, bodyweightOnlyFilter: true })
    ];

    for (const changed of variants) {
      expect(areMetconGenerationOptionsSnapshotsEqual(base, changed)).toBe(false);
    }
  });

  it('distingue undefined rispetto a valore valorizzato su tutte le opzioni opzionali', () => {
    const minimal = createMetconGenerationOptionsSnapshot({
      userLevel: 'intermediate'
    });

    expect(
      areMetconGenerationOptionsSnapshotsEqual(
        minimal,
        createMetconGenerationOptionsSnapshot({
          userLevel: 'intermediate',
          profileId: 'aerobic_endurance'
        })
      )
    ).toBe(false);
    expect(
      areMetconGenerationOptionsSnapshotsEqual(
        minimal,
        createMetconGenerationOptionsSnapshot({
          userLevel: 'intermediate',
          intensity: 'controlled'
        })
      )
    ).toBe(false);
    expect(
      areMetconGenerationOptionsSnapshotsEqual(
        minimal,
        createMetconGenerationOptionsSnapshot({
          userLevel: 'intermediate',
          durationFilter: 'random'
        })
      )
    ).toBe(false);
    expect(
      areMetconGenerationOptionsSnapshotsEqual(
        minimal,
        createMetconGenerationOptionsSnapshot({
          userLevel: 'intermediate',
          functionalCountFilter: 'random'
        })
      )
    ).toBe(false);
    expect(
      areMetconGenerationOptionsSnapshotsEqual(
        minimal,
        createMetconGenerationOptionsSnapshot({
          userLevel: 'intermediate',
          typeFilter: 'random'
        })
      )
    ).toBe(false);
    expect(
      areMetconGenerationOptionsSnapshotsEqual(
        minimal,
        createMetconGenerationOptionsSnapshot({
          userLevel: 'intermediate',
          bodyweightOnlyFilter: false
        })
      )
    ).toBe(false);
  });

  it('preserva e distingue correttamente false, 0 e null difensivo da undefined e da valori diversi', () => {
    const omitted = createMetconGenerationOptionsSnapshot({
      userLevel: 'intermediate'
    });
    const explicitZero = createMetconGenerationOptionsSnapshot({
      userLevel: 'intermediate',
      durationFilter: 0
    });
    const explicitFalse = createMetconGenerationOptionsSnapshot({
      userLevel: 'intermediate',
      bodyweightOnlyFilter: false
    });
    const runtimeNullProfile = createMetconGenerationOptionsSnapshot({
      userLevel: 'intermediate',
      profileId: null as unknown as undefined
    });
    const runtimeNullIntensity = createMetconGenerationOptionsSnapshot({
      userLevel: 'intermediate',
      intensity: null as unknown as undefined
    });

    expect(explicitZero.durationFilter).toBe(0);
    expect(areMetconGenerationOptionsSnapshotsEqual(omitted, explicitZero)).toBe(false);
    expect(
      areMetconGenerationOptionsSnapshotsEqual(
        explicitZero,
        createMetconGenerationOptionsSnapshot({
          userLevel: 'intermediate',
          durationFilter: 'random'
        })
      )
    ).toBe(false);

    expect(explicitFalse.bodyweightOnlyFilter).toBe(false);
    expect(areMetconGenerationOptionsSnapshotsEqual(omitted, explicitFalse)).toBe(false);
    expect(
      areMetconGenerationOptionsSnapshotsEqual(
        explicitFalse,
        createMetconGenerationOptionsSnapshot({
          userLevel: 'intermediate',
          bodyweightOnlyFilter: true
        })
      )
    ).toBe(false);

    expect(runtimeNullProfile.profileId).toBeNull();
    expect(areMetconGenerationOptionsSnapshotsEqual(omitted, runtimeNullProfile)).toBe(false);
    expect(runtimeNullIntensity.intensity).toBeNull();
    expect(areMetconGenerationOptionsSnapshotsEqual(omitted, runtimeNullIntensity)).toBe(false);
  });

  it('normalizza input equivalenti (chiavi opzionali omesse vs undefined, -0 vs 0, campi extra esclusi)', () => {
    const omitted = createMetconGenerationOptionsSnapshot({
      userLevel: 'beginner'
    });
    const explicitUndefined = createMetconGenerationOptionsSnapshot({
      profileId: undefined,
      intensity: undefined,
      userLevel: 'beginner',
      durationFilter: undefined,
      functionalCountFilter: undefined,
      typeFilter: undefined,
      bodyweightOnlyFilter: undefined
    });
    expect(explicitUndefined).toEqual(omitted);
    expect(areMetconGenerationOptionsSnapshotsEqual(omitted, explicitUndefined)).toBe(true);

    const negZero = createMetconGenerationOptionsSnapshot({
      userLevel: 'beginner',
      durationFilter: -0
    });
    const posZero = createMetconGenerationOptionsSnapshot({
      userLevel: 'beginner',
      durationFilter: 0
    });
    expect(Object.is(negZero.durationFilter, 0)).toBe(true);
    expect(areMetconGenerationOptionsSnapshotsEqual(negZero, posZero)).toBe(true);

    const withExtraField = createMetconGenerationOptionsSnapshot({
      userLevel: 'beginner',
      profileId: 'aerobic_endurance',
      extraIgnored: 'abc'
    } as unknown as Parameters<typeof createMetconGenerationOptionsSnapshot>[0]);
    const clean = createMetconGenerationOptionsSnapshot({
      userLevel: 'beginner',
      profileId: 'aerobic_endurance'
    });
    expect(withExtraField).toEqual(clean);
    expect('extraIgnored' in withExtraField).toBe(false);
    expect(areMetconGenerationOptionsSnapshotsEqual(withExtraField, clean)).toBe(true);
  });
});

