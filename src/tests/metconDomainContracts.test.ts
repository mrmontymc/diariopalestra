import { describe, expect, it } from 'vitest';
import type {
  MetconConfig,
  MetconMovementItem,
  MetconResultLog,
  ResolvedMetconMovementSemanticSnapshot,
  UnresolvedMetconMovementSemanticSnapshot,
} from '../types/workout';
import type {
  LegacyMetconProtocolType,
  MetconDomainWorkout,
  MetconDurationEvaluability,
  MetconIntervalSequenceSpec,
  MetconProtocolKind,
  MetconRepScheme,
  MetconStation,
  MetconTimingContract,
  MetconWorkoutBlock,
} from '../types/metconDomain';
import {
  METCON_COMPLETION_STATES,
  METCON_DURATION_EVALUABILITIES,
  METCON_PROTOCOL_KINDS,
  METCON_TIMER_OUTCOMES,
  PROTOCOL_DEFAULT_TIMER_STRATEGY,
  evaluateDurationEvaluability,
  getDefaultTimerStrategyForProtocol,
  mapLegacyMetconTypeReadOnly,
  resolveCompletionOutcome,
  validateDomainWorkoutContracts,
  validateIntervalSequence,
  validateRepScheme,
  validateTimingContract,
} from '../utils/metconDomainContracts';
import { METCON_FORMAT_TYPES } from '../utils/metconCatalog';
import { getConditioningProfile } from '../utils/metconProfiles';
import {
  evaluateProtocolProfileCoherence,
  getMetconProtocolFamily,
} from '../utils/metconTiming';
import { mapProtocolCoherenceToUi } from '../utils/metconUiOptions';

function makeMovement(overrides: Partial<MetconMovementItem> = {}): MetconMovementItem {
  return {
    name: 'Air Squat',
    repsOrDist: '15 rep',
    prescriptionUnit: 'ripetizioni',
    repsNum: 15,
    ...overrides,
  };
}

function makeTimedMovement(
  name: string,
  durationSec: number,
  overrides: Partial<MetconMovementItem> = {}
): MetconMovementItem {
  return {
    name,
    repsOrDist: `${durationSec}s`,
    prescriptionUnit: 'secondi',
    durationSec,
    ...overrides,
  };
}

function makeWorkout(overrides: Partial<MetconDomainWorkout> = {}): MetconDomainWorkout {
  const protocolKind: MetconProtocolKind = overrides.protocolKind ?? 'amrap';
  return {
    title: 'Test WOD',
    protocolKind,
    origin: { originKind: 'custom' },
    timerStrategy: getDefaultTimerStrategyForProtocol(protocolKind),
    blocks: [
      {
        order: 0,
        role: 'main',
        protocolKind,
        movements: [makeMovement()],
      },
    ],
    timing: {
      estimatedDurationSec: null,
      durationEvaluability: 'not_evaluable',
    },
    ...overrides,
  };
}

describe('METCON V1 Domain Model & Validation Contracts (M.4.3.4-R1)', () => {
  // 1. Distinzione tra for_time e rounds_for_time (RFT)
  it('1. mantiene distinti for_time e rounds_for_time nel catalogo protocolli', () => {
    expect(METCON_PROTOCOL_KINDS).toContain('for_time');
    expect(METCON_PROTOCOL_KINDS).toContain('rounds_for_time');
    expect(new Set(METCON_PROTOCOL_KINDS).size).toBe(METCON_PROTOCOL_KINDS.length);
    expect(METCON_PROTOCOL_KINDS).toHaveLength(10);

    const forTime = makeWorkout({
      title: 'Single Chipper',
      protocolKind: 'for_time',
      blocks: [
        {
          order: 0,
          role: 'main',
          protocolKind: 'for_time',
          movements: [makeMovement({ name: 'Burpee', repsOrDist: '100 rep', repsNum: 100 })],
        },
      ],
    });
    const rft = makeWorkout({
      title: '5 RFT',
      protocolKind: 'rounds_for_time',
      blocks: [
        {
          order: 0,
          role: 'main',
          protocolKind: 'rounds_for_time',
          rounds: 5,
          repScheme: { kind: 'constant', rounds: 5 },
          movements: [makeMovement()],
        },
      ],
    });

    expect(forTime.protocolKind).not.toBe(rft.protocolKind);
    expect(validateDomainWorkoutContracts(forTime).structuralValidity.ok).toBe(true);
    expect(validateDomainWorkoutContracts(rft).structuralValidity.ok).toBe(true);
  });

  // 2. Identità autonoma di RFT
  it('2. impone identità autonoma e vincoli strutturali propri a rounds_for_time', () => {
    const rftMissingRounds = makeWorkout({
      protocolKind: 'rounds_for_time',
      blocks: [
        {
          order: 0,
          role: 'main',
          protocolKind: 'rounds_for_time',
          rounds: 1,
          movements: [makeMovement()],
        },
      ],
    });
    const missingRoundsReport = validateDomainWorkoutContracts(rftMissingRounds);
    expect(missingRoundsReport.structuralValidity.ok).toBe(false);
    expect(missingRoundsReport.canAccept).toBe(false);
    expect(
      missingRoundsReport.structuralValidity.errors.some(e =>
        e.includes('rounds_for_time') && e.includes('almeno 2')
      )
    ).toBe(true);

    const rftWithoutRftBlock = makeWorkout({
      protocolKind: 'rounds_for_time',
      blocks: [
        {
          order: 0,
          role: 'main',
          protocolKind: 'for_time',
          rounds: 3,
          movements: [makeMovement()],
        },
      ],
    });
    const wrongBlockReport = validateDomainWorkoutContracts(rftWithoutRftBlock);
    expect(wrongBlockReport.structuralValidity.ok).toBe(false);
    expect(
      wrongBlockReport.structuralValidity.errors.some(e =>
        e.includes('preservare almeno un blocco con protocolKind="rounds_for_time"')
      )
    ).toBe(true);

    const rftWithSequenceScheme = makeWorkout({
      title: 'Fran',
      protocolKind: 'rounds_for_time',
      origin: { originKind: 'crossfit_benchmark', catalogRefId: 'cf_fran', displayName: 'Fran' },
      blocks: [
        {
          order: 0,
          role: 'main',
          protocolKind: 'rounds_for_time',
          repScheme: { kind: 'sequence', values: [21, 15, 9] },
          movements: [
            makeMovement({ name: 'Thruster', repsOrDist: '21-15-9', weightKg: 42.5 }),
            makeMovement({ name: 'Pull-up', repsOrDist: '21-15-9' }),
          ],
        },
      ],
    });
    expect(validateDomainWorkoutContracts(rftWithSequenceScheme).structuralValidity.ok).toBe(true);
  });

  // 3. Compatibilità concettuale tra RFT e strategia timer ascendente
  it('3. condivide stopwatch_up tra for_time e rounds_for_time senza fonderne la semantica', () => {
    expect(PROTOCOL_DEFAULT_TIMER_STRATEGY.for_time).toBe('stopwatch_up');
    expect(PROTOCOL_DEFAULT_TIMER_STRATEGY.rounds_for_time).toBe('stopwatch_up');
    expect(getDefaultTimerStrategyForProtocol('for_time')).toBe('stopwatch_up');
    expect(getDefaultTimerStrategyForProtocol('rounds_for_time')).toBe('stopwatch_up');
    expect(getDefaultTimerStrategyForProtocol('amrap')).toBe('countdown_window');
    expect(getDefaultTimerStrategyForProtocol('rounds_cap')).toBe('countdown_window');
    expect(getDefaultTimerStrategyForProtocol('emom')).toBe('emom_intervals');
    expect(getDefaultTimerStrategyForProtocol('tabata')).toBe('tabata_20_10');
    expect(getDefaultTimerStrategyForProtocol('interval')).toBe('structured_intervals');
    expect(getDefaultTimerStrategyForProtocol('multi_event')).toBe('multi_stage');
  });

  // 4. Rappresentazione dei round
  it('4. valida coerenza e positività dei round del blocco rispetto a repScheme', () => {
    const zeroRoundBlock: MetconWorkoutBlock = {
      order: 0,
      role: 'main',
      protocolKind: 'for_time',
      rounds: 0,
      movements: [makeMovement()],
    };
    expect(
      validateDomainWorkoutContracts(makeWorkout({ protocolKind: 'for_time', blocks: [zeroRoundBlock] }))
        .structuralValidity.ok
    ).toBe(false);

    const fractionalRoundBlock: MetconWorkoutBlock = {
      order: 0,
      role: 'main',
      protocolKind: 'rounds_for_time',
      rounds: 2.5,
      movements: [makeMovement()],
    };
    expect(
      validateDomainWorkoutContracts(
        makeWorkout({ protocolKind: 'rounds_for_time', blocks: [fractionalRoundBlock] })
      ).structuralValidity.ok
    ).toBe(false);

    const mismatchedRounds = validateRepScheme(
      { kind: 'constant', rounds: 5, repsPerRound: 10 },
      3,
      2
    );
    expect(mismatchedRounds.some(e => e.includes('Incoerenza tra rounds'))).toBe(true);

    const mismatchedSeqLen = validateRepScheme(
      { kind: 'sequence', values: [21, 15, 9] },
      4,
      2
    );
    expect(mismatchedSeqLen.some(e => e.includes('Incoerenza tra rounds'))).toBe(true);
  });

  // 5. Rappresentazione degli schemi di ripetizioni (constant, sequence, per_movement)
  it('5. supporta schemi constant, sequence (21-15-9 / piramide) e per_movement (ladder)', () => {
    const constant: MetconRepScheme = { kind: 'constant', rounds: 5, repsPerRound: 20 };
    expect(validateRepScheme(constant, 5, 2)).toEqual([]);

    const franSequence: MetconRepScheme = { kind: 'sequence', values: [21, 15, 9] };
    expect(validateRepScheme(franSequence, 3, 2)).toEqual([]);

    const pyramid: MetconRepScheme = { kind: 'sequence', values: [2, 4, 6, 8, 6, 4, 2] };
    expect(validateRepScheme(pyramid, 7, 1)).toEqual([]);

    // Esempio ladder tipo Jason / Tommy V
    const ladder: MetconRepScheme = {
      kind: 'per_movement',
      rounds: 5,
      byMovementIndex: {
        0: [100, 75, 50, 25, 10],
        1: [5, 10, 15, 20, 25],
      },
    };
    expect(validateRepScheme(ladder, 5, 2)).toEqual([]);

    // Casi invalidi
    expect(validateRepScheme({ kind: 'sequence', values: [] }, undefined, 1).length).toBeGreaterThan(0);
    expect(validateRepScheme({ kind: 'sequence', values: [21, 0, 9] }, 3, 1).length).toBeGreaterThan(0);
    expect(
      validateRepScheme(
        { kind: 'per_movement', rounds: 3, byMovementIndex: { 5: [10, 10, 10] } },
        3,
        2
      ).length
    ).toBeGreaterThan(0);
    expect(
      validateRepScheme(
        { kind: 'per_movement', rounds: 3, byMovementIndex: { 0: [10, 10] } },
        3,
        1
      ).length
    ).toBeGreaterThan(0);
  });

  // 6. Blocchi compositivi (buy_in, main, cash_out, multi_event)
  it('6. valida blocchi compositivi buy_in/main/cash_out e multi_event, rifiutando duplicati o emomMode improprio', () => {
    const composite = makeWorkout({
      title: 'Buy-in + Main + Cash-out',
      protocolKind: 'for_time',
      blocks: [
        {
          order: 0,
          role: 'buy_in',
          label: 'Buy-in',
          protocolKind: 'for_time',
          movements: [makeMovement({ name: 'Run', repsOrDist: '800 m', prescriptionUnit: 'metri', distanceMeters: 800 })],
        },
        {
          order: 1,
          role: 'main',
          label: 'Main',
          protocolKind: 'rounds_for_time',
          rounds: 3,
          movements: [makeMovement({ name: 'KB Swing', repsOrDist: '21 rep', repsNum: 21 })],
        },
        {
          order: 2,
          role: 'cash_out',
          label: 'Cash-out',
          protocolKind: 'for_time',
          movements: [makeMovement({ name: 'Row', repsOrDist: '500 m', prescriptionUnit: 'metri', distanceMeters: 500 })],
        },
      ],
    });
    expect(validateDomainWorkoutContracts(composite).structuralValidity.ok).toBe(true);

    const multiEvent = makeWorkout({
      title: 'Navy SEAL PST',
      protocolKind: 'multi_event',
      origin: { originKind: 'navy_seal', catalogRefId: 'ns_pst' },
      blocks: [
        { order: 0, role: 'event', label: 'Swim 500yd', protocolKind: 'for_time', movements: [makeMovement({ name: 'Swim', repsOrDist: '500 yd' })] },
        { order: 1, role: 'event', label: 'Push-up', protocolKind: 'amrap', prescribedDurationSec: 120, movements: [makeMovement({ name: 'Push-up', repsOrDist: 'max' })] },
      ],
    });
    expect(validateDomainWorkoutContracts(multiEvent).structuralValidity.ok).toBe(true);

    const duplicateOrder = makeWorkout({
      blocks: [
        { order: 0, role: 'buy_in', protocolKind: 'for_time', movements: [makeMovement()] },
        { order: 0, role: 'main', protocolKind: 'for_time', movements: [makeMovement()] },
      ],
    });
    expect(
      validateDomainWorkoutContracts(duplicateOrder).structuralValidity.errors.some(e =>
        e.includes('duplicato')
      )
    ).toBe(true);

    const invalidEmomField = makeWorkout({
      protocolKind: 'for_time',
      blocks: [
        {
          order: 0,
          role: 'main',
          protocolKind: 'for_time',
          emomMode: 'all_movements',
          emomIntervalSec: 60,
          movements: [makeMovement()],
        },
      ],
    });
    const invalidEmomErrors = validateDomainWorkoutContracts(invalidEmomField).structuralValidity.errors;
    expect(invalidEmomErrors.some(e => e.includes('emomMode'))).toBe(true);
    expect(invalidEmomErrors.some(e => e.includes('emomIntervalSec'))).toBe(true);
  });

  // 7. Recuperi e sequenze (tutti e 4 i restMode + repeatMode + contraddizioni)
  it('7. valida tutti i casi di sequenze e recuperi rifiutando configurazioni contraddittorie', () => {
    const timedA: MetconStation = {
      order: 0,
      completionTrigger: 'duration',
      workSec: 40,
      movements: [makeTimedMovement('Row', 40)],
    };
    const timedB: MetconStation = {
      order: 1,
      completionTrigger: 'duration',
      workSec: 30,
      movements: [makeTimedMovement('Plank', 30)],
    };

    const cases: MetconIntervalSequenceSpec[] = [
      // none + full_sequence
      { repeatMode: 'full_sequence', rounds: 4, stations: [timedA, timedB], restMode: 'none' },
      // none + per_station
      { repeatMode: 'per_station', rounds: 3, stations: [timedA, timedB], restMode: 'none' },
      // after_each_station + full_sequence (default includeFinalRest=false & explicit true)
      {
        repeatMode: 'full_sequence',
        rounds: 3,
        stations: [
          { ...timedA, restAfterSec: 20 },
          { ...timedB, restAfterSec: 15 },
        ],
        restMode: 'after_each_station',
      },
      {
        repeatMode: 'per_station',
        rounds: 2,
        stations: [
          { ...timedA, restAfterSec: 20 },
          { ...timedB, restAfterSec: 15 },
        ],
        restMode: 'after_each_station',
        includeFinalRest: true,
      },
      // after_sequence + includeFinalRest
      {
        repeatMode: 'full_sequence',
        rounds: 3,
        stations: [timedA, timedB],
        restMode: 'after_sequence',
        restAfterSequenceSec: 60,
        includeFinalRest: true,
      },
      // between_rounds + full_sequence + includeFinalRest: false (D2/D3)
      {
        repeatMode: 'full_sequence',
        rounds: 4,
        stations: [timedA, timedB],
        restMode: 'between_rounds',
        restBetweenRoundsSec: 90,
        includeFinalRest: false,
      },
    ];
    for (const seq of cases) {
      expect(validateIntervalSequence(seq)).toEqual([]);
    }

    // D2: per_station + between_rounds deve essere rifiutato
    expect(
      validateIntervalSequence({
        repeatMode: 'per_station',
        rounds: 4,
        stations: [timedA, timedB],
        restMode: 'between_rounds',
        restBetweenRoundsSec: 90,
        includeFinalRest: false,
      }).some(e => e.includes('between_rounds'))
    ).toBe(true);

    // D3: between_rounds + includeFinalRest=true deve essere rifiutato
    expect(
      validateIntervalSequence({
        repeatMode: 'full_sequence',
        rounds: 3,
        stations: [timedA, timedB],
        restMode: 'between_rounds',
        restBetweenRoundsSec: 60,
        includeFinalRest: true,
      }).some(e => e.includes('includeFinalRest=true'))
    ).toBe(true);

    // Recuperi contraddittori devono essere rifiutati
    expect(
      validateIntervalSequence({
        repeatMode: 'full_sequence',
        rounds: 3,
        stations: [{ ...timedA, restAfterSec: 15 }],
        restMode: 'none',
      }).some(e => e.includes('contraddice restMode'))
    ).toBe(true);

    expect(
      validateIntervalSequence({
        repeatMode: 'full_sequence',
        rounds: 3,
        stations: [timedA, timedB],
        restMode: 'after_each_station',
      }).some(e => e.includes('richiede almeno una stazione'))
    ).toBe(true);

    expect(
      validateIntervalSequence({
        repeatMode: 'full_sequence',
        rounds: 3,
        stations: [timedA, timedB],
        restMode: 'between_rounds',
      }).some(e => e.includes('restBetweenRoundsSec > 0'))
    ).toBe(true);

    expect(
      validateIntervalSequence({
        repeatMode: 'full_sequence',
        rounds: 3,
        stations: [timedA, timedB],
        restMode: 'after_sequence',
        restAfterSequenceSec: 30,
        restBetweenRoundsSec: 60,
      }).some(e => e.includes('restBetweenRoundsSec > 0 contraddice'))
    ).toBe(true);

    expect(
      validateIntervalSequence({
        repeatMode: 'full_sequence',
        rounds: 3,
        stations: [timedA, timedB],
        restMode: 'none',
        includeFinalRest: true,
      }).some(e => e.includes('includeFinalRest=true'))
    ).toBe(true);
  });

  // 8. Stazioni temporizzate e a ripetizioni
  it('8. distingue stazioni temporizzate (duration) e a prescrizione (prescription)', () => {
    const validDuration: MetconStation = {
      order: 0,
      completionTrigger: 'duration',
      workSec: 45,
      movements: [makeTimedMovement('Wall Sit', 45)],
    };
    const validPrescription: MetconStation = {
      order: 1,
      completionTrigger: 'prescription',
      movements: [makeMovement({ name: 'Pull-up', repsOrDist: '12 rep', repsNum: 12 })],
    };

    expect(
      validateIntervalSequence({
        repeatMode: 'full_sequence',
        rounds: 3,
        stations: [validDuration],
        restMode: 'none',
      })
    ).toEqual([]);

    expect(
      validateIntervalSequence({
        repeatMode: 'full_sequence',
        rounds: 3,
        stations: [validPrescription],
        restMode: 'none',
      })
    ).toEqual([]);

    const invalidDurationZero = {
      order: 0,
      completionTrigger: 'duration',
      workSec: 0,
      movements: [makeTimedMovement('Plank', 30)],
    } as MetconStation;
    expect(
      validateIntervalSequence({
        repeatMode: 'full_sequence',
        rounds: 2,
        stations: [invalidDurationZero],
        restMode: 'none',
      }).some(e => e.includes('workSec deve essere > 0'))
    ).toBe(true);

    // Simula input runtime con workSec indebito su stazione a prescrizione
    const invalidPrescriptionWithWorkSec = {
      order: 0,
      completionTrigger: 'prescription',
      workSec: 30,
      movements: [makeMovement()],
    } as unknown as MetconStation;
    expect(
      validateIntervalSequence({
        repeatMode: 'full_sequence',
        rounds: 2,
        stations: [invalidPrescriptionWithWorkSec],
        restMode: 'none',
      }).some(e => e.includes('non deve dichiarare workSec implicito'))
    ).toBe(true);
  });

  // 9. Sequenze miste
  it('9. accetta sequenze miste (duration + prescription) classificandole partially_evaluable', () => {
    const mixedWorkout = makeWorkout({
      title: 'Mixed Interval',
      protocolKind: 'interval',
      blocks: [
        {
          order: 0,
          role: 'interval_block',
          protocolKind: 'interval',
          intervalSequence: {
            repeatMode: 'full_sequence',
            rounds: 4,
            restMode: 'after_sequence',
            restAfterSequenceSec: 60,
            stations: [
              {
                order: 0,
                completionTrigger: 'duration',
                workSec: 45,
                movements: [makeTimedMovement('Echo Bike', 45)],
              },
              {
                order: 1,
                completionTrigger: 'prescription',
                movements: [makeMovement({ name: 'Goblet Squat', repsOrDist: '15 rep', repsNum: 15 })],
              },
            ],
          },
          movements: [],
        },
      ],
      timing: {
        estimatedDurationSec: null,
        durationEvaluability: 'partially_evaluable',
      },
    });

    const report = validateDomainWorkoutContracts(mixedWorkout);
    expect(report.structuralValidity.ok).toBe(true);
    expect(report.temporalFeasibility.status).toBe('feasible');
    expect(report.durationEvaluability).toBe('partially_evaluable');
    expect(report.canAccept).toBe(true);
  });

  // 10. Distinzione tra le sei dimensioni temporali
  it('10. separa formalmente le sei dimensioni temporali di MetconTimingContract', () => {
    const timing: MetconTimingContract = {
      desiredDurationSec: 900,
      prescribedDurationSec: 720,
      estimatedDurationSec: 660,
      timeCapSec: 1200,
      actualElapsedSec: 642,
      durationEvaluability: 'evaluable',
    };
    expect(validateTimingContract(timing, 'for_time')).toEqual([]);

    // free non deve avere timeCapSec
    expect(
      validateTimingContract({ ...timing, timeCapSec: 600 }, 'free').some(e =>
        e.includes('free') && e.includes('timeCapSec')
      )
    ).toBe(true);

    // estimatedDurationSec numerica rifiutata se not_evaluable
    expect(
      validateTimingContract(
        {
          desiredDurationSec: 600,
          estimatedDurationSec: 540,
          durationEvaluability: 'not_evaluable',
        },
        'amrap'
      ).some(e => e.includes('not_evaluable'))
    ).toBe(true);

    // Valori negativi/zero rifiutati (actualElapsedSec accetta 0)
    expect(
      validateTimingContract(
        {
          desiredDurationSec: 0,
          prescribedDurationSec: -10,
          estimatedDurationSec: null,
          actualElapsedSec: 0,
          durationEvaluability: 'not_evaluable',
        },
        'amrap'
      ).length
    ).toBe(2);
  });

  // 11. Valori ammessi di durationEvaluability
  it('11. accetta solo i valori canonici di durationEvaluability senza inventare stime', () => {
    expect(METCON_DURATION_EVALUABILITIES).toEqual([
      'evaluable',
      'partially_evaluable',
      'not_evaluable',
    ]);

    const invalidTiming = {
      estimatedDurationSec: null,
      durationEvaluability: 'estimation_pending',
    } as unknown as MetconTimingContract;
    expect(
      validateTimingContract(invalidTiming, 'amrap').some(e =>
        e.includes('durationEvaluability non valido')
      )
    ).toBe(true);

    const allTimed = makeWorkout({
      protocolKind: 'emom',
      blocks: [
        {
          order: 0,
          role: 'main',
          protocolKind: 'emom',
          emomIntervalSec: 60,
          movements: [makeTimedMovement('Hollow Hold', 30), makeTimedMovement('SkiErg', 20)],
        },
      ],
    });
    expect(evaluateDurationEvaluability(allTimed)).toBe('evaluable');

    const mixedMovements = makeWorkout({
      protocolKind: 'for_time',
      blocks: [
        {
          order: 0,
          role: 'main',
          protocolKind: 'for_time',
          movements: [makeTimedMovement('Plank', 45), makeMovement({ name: 'Push-up' })],
        },
      ],
    });
    expect(evaluateDurationEvaluability(mixedMovements)).toBe('partially_evaluable');

    const repsOnlyAmrap = makeWorkout({
      protocolKind: 'amrap',
      timing: {
        prescribedDurationSec: 600,
        estimatedDurationSec: null,
        durationEvaluability: 'not_evaluable',
      },
    });
    expect(evaluateDurationEvaluability(repsOnlyAmrap)).toBe('not_evaluable');

    const tabataWithRounds = makeWorkout({
      protocolKind: 'tabata',
      blocks: [
        { order: 0, role: 'main', protocolKind: 'tabata', rounds: 8, movements: [makeMovement()] },
      ],
    });
    expect(evaluateDurationEvaluability(tabataWithRounds)).toBe('evaluable');

    const allowed: readonly MetconDurationEvaluability[] = METCON_DURATION_EVALUABILITIES;
    expect(allowed).not.toContain('unknown');
  });

  // 12. Indipendenza dei tre livelli di validazione
  it('12. valuta indipendentemente structuralValidity, temporalFeasibility e durationEvaluability', () => {
    // AMRAP valido, feasible, ma not_evaluable -> comunque accettabile (canAccept = true)
    const amrapReps = makeWorkout({
      protocolKind: 'amrap',
      timing: {
        prescribedDurationSec: 600,
        estimatedDurationSec: null,
        durationEvaluability: 'not_evaluable',
      },
    });
    const amrapReport = validateDomainWorkoutContracts(amrapReps);
    expect(amrapReport.structuralValidity.ok).toBe(true);
    expect(amrapReport.temporalFeasibility.status).toBe('feasible');
    expect(amrapReport.durationEvaluability).toBe('not_evaluable');
    expect(amrapReport.canAccept).toBe(true);

    // EMOM strutturalmente valido ed evaluable, ma temporalmente NON feasible (overflow) -> canAccept = false
    const emomOverflow = makeWorkout({
      protocolKind: 'emom',
      blocks: [
        {
          order: 0,
          role: 'main',
          protocolKind: 'emom',
          emomMode: 'all_movements',
          emomIntervalSec: 60,
          movements: [makeTimedMovement('Row', 40), makeTimedMovement('Bike', 35)],
        },
      ],
      timing: {
        estimatedDurationSec: null,
        durationEvaluability: 'evaluable',
      },
    });
    const emomReport = validateDomainWorkoutContracts(emomOverflow);
    expect(emomReport.structuralValidity.ok).toBe(true);
    expect(emomReport.temporalFeasibility.status).toBe('not_feasible');
    expect(emomReport.durationEvaluability).toBe('evaluable');
    expect(emomReport.canAccept).toBe(false);

    // For Time puro senza timeCap -> feasible non applicabile ('not_applicable')
    const freeForTime = makeWorkout({
      protocolKind: 'for_time',
      blocks: [
        {
          order: 0,
          role: 'main',
          protocolKind: 'for_time',
          movements: [makeMovement({ name: 'Pull-up', repsOrDist: '50 rep', repsNum: 50 })],
        },
      ],
    });
    const ftReport = validateDomainWorkoutContracts(freeForTime);
    expect(ftReport.structuralValidity.ok).toBe(true);
    expect(ftReport.temporalFeasibility.status).toBe('not_applicable');
    expect(ftReport.durationEvaluability).toBe('not_evaluable');
    expect(ftReport.canAccept).toBe(true);
  });

  // 13. Distinzione tra timerOutcome e completionState
  it('13. non confonde timerOutcome con completionState (timer scaduto != completato)', () => {
    expect(METCON_TIMER_OUTCOMES).toEqual([
      'not_started',
      'running',
      'protocol_finished',
      'time_cap_reached',
      'interrupted',
    ]);
    expect(METCON_COMPLETION_STATES).toEqual(['completed', 'partial', 'unverified']);

    const expiredNoEvidence = resolveCompletionOutcome({
      protocolKind: 'amrap',
      timerOutcome: 'protocol_finished',
    });
    expect(expiredNoEvidence.timerOutcome).toBe('protocol_finished');
    expect(expiredNoEvidence.completionState).toBe('unverified');
    expect(expiredNoEvidence.evidenceKind).toBe('insufficient_evidence');

    const capNoEvidence = resolveCompletionOutcome({
      protocolKind: 'for_time',
      timerOutcome: 'time_cap_reached',
    });
    expect(capNoEvidence.timerOutcome).toBe('time_cap_reached');
    expect(capNoEvidence.completionState).toBe('unverified');
    expect(capNoEvidence.evidenceKind).toBe('insufficient_evidence');
  });

  // 14. Stati completed, partial, unverified
  it('14. determina correttamente completed, partial e unverified per protocolli task-based e time-domain', () => {
    const rftComplete = resolveCompletionOutcome({
      protocolKind: 'rounds_for_time',
      timerOutcome: 'protocol_finished',
      targetRounds: 5,
      roundsCompleted: 5,
    });
    expect(rftComplete.completionState).toBe('completed');
    expect(rftComplete.evidenceKind).toBe('objective_complete');
    expect(rftComplete.finishedBeforeCap).toBe(true);

    const rftCappedPartial = resolveCompletionOutcome({
      protocolKind: 'rounds_for_time',
      timerOutcome: 'time_cap_reached',
      targetRounds: 5,
      roundsCompleted: 3,
      partialReps: 12,
    });
    expect(rftCappedPartial.completionState).toBe('partial');
    expect(rftCappedPartial.evidenceKind).toBe('objective_incomplete');
    expect(rftCappedPartial.finishedBeforeCap).toBe(false);

    const amrapFinishedWithWork = resolveCompletionOutcome({
      protocolKind: 'amrap',
      timerOutcome: 'protocol_finished',
      roundsCompleted: 4,
      partialReps: 8,
    });
    expect(amrapFinishedWithWork.completionState).toBe('completed');
    expect(amrapFinishedWithWork.evidenceKind).toBe('objective_complete');

    const interruptedWithWork = resolveCompletionOutcome({
      protocolKind: 'emom',
      timerOutcome: 'interrupted',
      roundsCompleted: 2,
    });
    expect(interruptedWithWork.completionState).toBe('unverified');
    expect(interruptedWithWork.evidenceKind).toBe('insufficient_evidence');

    const interruptedNoWork = resolveCompletionOutcome({
      protocolKind: 'emom',
      timerOutcome: 'interrupted',
    });
    expect(interruptedNoWork.completionState).toBe('unverified');
    expect(interruptedNoWork.evidenceKind).toBe('insufficient_evidence');
  });

  // 15. Impossibilità di confondere conferma manuale con evidenza oggettiva
  it('15. impedisce alla conferma manuale di mascherare incompletezza oggettiva e la marca user_confirmed quando applicata', () => {
    const overrideIncomplete = resolveCompletionOutcome({
      protocolKind: 'rounds_for_time',
      timerOutcome: 'time_cap_reached',
      targetRounds: 5,
      roundsCompleted: 4,
      userConfirmedComplete: true,
    });
    expect(overrideIncomplete.completionState).toBe('partial');
    expect(overrideIncomplete.evidenceKind).toBe('objective_incomplete');
    expect(overrideIncomplete.manualConfirmationApplied).toBe(false);
    expect(overrideIncomplete.confirmationRejectedReason).toBeDefined();

    const overrideInterrupted = resolveCompletionOutcome({
      protocolKind: 'emom',
      timerOutcome: 'interrupted',
      roundsCompleted: 3,
      userConfirmedComplete: true,
    });
    expect(overrideInterrupted.completionState).toBe('completed');
    expect(overrideInterrupted.evidenceKind).toBe('user_confirmed');
    expect(overrideInterrupted.manualConfirmationApplied).toBe(true);
    expect(overrideInterrupted.confirmationRejectedReason).toBeUndefined();

    const overrideMissingVolume = resolveCompletionOutcome({
      protocolKind: 'for_time',
      timerOutcome: 'protocol_finished',
      missingVolumeKnown: true,
      userConfirmedComplete: true,
    });
    expect(overrideMissingVolume.completionState).toBe('partial');
    expect(overrideMissingVolume.evidenceKind).toBe('objective_incomplete');
    expect(overrideMissingVolume.manualConfirmationApplied).toBe(false);

    const confirmedWhenUnverified = resolveCompletionOutcome({
      protocolKind: 'free',
      timerOutcome: 'protocol_finished',
      userConfirmedComplete: true,
    });
    expect(confirmedWhenUnverified.completionState).toBe('completed');
    expect(confirmedWhenUnverified.evidenceKind).toBe('user_confirmed');
    expect(confirmedWhenUnverified.manualConfirmationApplied).toBe(true);
    expect(confirmedWhenUnverified.evidenceKind).not.toBe('objective_complete');
  });

  // 16. Compatibilità dei contratti nuovi con i tipi legacy
  it('16. preserva compatibilità read-only con MetconConfig, MetconResultLog e snapshot S1-R/S1-U', () => {
    const legacyTypes: readonly LegacyMetconProtocolType[] = [
      'amrap',
      'for_time',
      'rounds_cap',
      'emom',
      'tabata',
      'free',
    ];
    for (const legacyType of legacyTypes) {
      expect(mapLegacyMetconTypeReadOnly(legacyType)).toBe(legacyType);
    }
    // Solo se esplicitamente segnalato come template a round viene mappato a rounds_for_time
    expect(mapLegacyMetconTypeReadOnly('for_time', { isExplicitRoundBasedTemplate: true })).toBe(
      'rounds_for_time'
    );
    expect(mapLegacyMetconTypeReadOnly('amrap', { isExplicitRoundBasedTemplate: true })).toBe(
      'amrap'
    );

    const s1Resolved: ResolvedMetconMovementSemanticSnapshot = {
      formulaVersion: 1,
      variantResolved: true,
      resolvedVariantId: 'var_burpee',
      originalName: 'Burpee',
      category: 'accessorio',
      equipment: 'corpo libero',
      primaryMuscleGroup: 'full',
      isBodyweight: true,
    };
    const s1Unresolved: UnresolvedMetconMovementSemanticSnapshot = {
      formulaVersion: 1,
      variantResolved: false,
      originalName: 'Custom Odd Object',
    };

    const legacyType = 'for_time' as const;
    const legacyConfig: MetconConfig = {
      id: 'legacy-1',
      title: '3 giri a tempo',
      type: legacyType,
      durationSec: 600,
      targetRounds: 3,
      timeCapSec: 600,
      movements: [
        makeMovement({ name: 'Burpee', semanticSnapshot: s1Resolved }),
        makeMovement({ name: 'Custom Odd Object', semanticSnapshot: s1Unresolved }),
      ],
      instructions: 'Completa 3 giri nel minor tempo possibile.',
    };

    const legacyResult: MetconResultLog = {
      title: legacyConfig.title,
      type: legacyType,
      movements: legacyConfig.movements,
      roundsCompleted: 3,
      partialReps: 0,
      elapsedTimeSec: 410,
      sensations: 'Ritmo costante',
      instructions: legacyConfig.instructions,
      finishedBeforeCap: true,
      targetRounds: 3,
      timeCapSec: 600,
    };

    const bridgedWorkout = makeWorkout({
      id: legacyConfig.id,
      title: legacyConfig.title,
      protocolKind: mapLegacyMetconTypeReadOnly(legacyType),
      legacySourceType: legacyType,
      blocks: [
        {
          order: 0,
          role: 'main',
          protocolKind: mapLegacyMetconTypeReadOnly(legacyType),
          rounds: legacyConfig.targetRounds,
          timeCapSec: legacyConfig.timeCapSec,
          movements: legacyConfig.movements,
        },
      ],
      timing: {
        timeCapSec: legacyConfig.timeCapSec,
        actualElapsedSec: legacyResult.elapsedTimeSec,
        estimatedDurationSec: null,
        durationEvaluability: 'not_evaluable',
      },
      instructions: legacyConfig.instructions,
    });

    expect(validateDomainWorkoutContracts(bridgedWorkout).structuralValidity.ok).toBe(true);
    expect(bridgedWorkout.legacySourceType).toBe('for_time');
    expect(bridgedWorkout.protocolKind).toBe('for_time');
    expect(bridgedWorkout.blocks[0].movements[0].semanticSnapshot).toEqual(s1Resolved);
    expect(bridgedWorkout.blocks[0].movements[1].semanticSnapshot).toEqual(s1Unresolved);
  });

  it('R5.2.2-A: mantiene separati i formati legacy da INTERVAL e supporta la coerenza profilo esplicita per interval', () => {
    expect(METCON_FORMAT_TYPES as readonly string[]).not.toContain('interval');
    expect(getMetconProtocolFamily('interval')).toBe('structured_interval');
    expect(getMetconProtocolFamily('emom')).toBe('structured_interval');
    expect(getMetconProtocolFamily('tabata')).toBe('structured_interval');
    expect(getMetconProtocolFamily('amrap')).toBe('continuous');
    expect(getMetconProtocolFamily('for_time')).toBe('continuous');

    const aerobic = getConditioningProfile('aerobic_endurance')!;
    const intervalReport = evaluateProtocolProfileCoherence({
      profile: aerobic,
      format: 'interval',
    })!;
    expect(intervalReport.selectedFormat).toBe('interval');
    expect(intervalReport.protocolFamily).toBe('structured_interval');
    expect(intervalReport.compatibility).toBe('partial_approximation');
    expect(intervalReport.satisfiesWorkRestCharacter).toBe(false);
    expect(intervalReport.isPreferredSupportedFormat).toBe(false);
    expect(intervalReport.engineCapabilityLimit).toBeNull();
    expect(
      intervalReport.rationale.some(r =>
        r.includes('fuori dai formati preferiti del profilo')
      )
    ).toBe(true);

    const uiInterval = mapProtocolCoherenceToUi(intervalReport)!;
    expect(uiInterval.selectedFormat).toBe('interval');
    expect(uiInterval.selectedFormatLabel).toBe('Intervalli');
    expect(uiInterval.protocolFamily).toBe('structured_interval');

    // Comportamento legacy invariato
    const legacyAmrap = evaluateProtocolProfileCoherence({
      profile: aerobic,
      format: 'amrap',
    })!;
    expect(legacyAmrap.selectedFormat).toBe('amrap');
    expect(legacyAmrap.compatibility).toBe('aligned');
    expect(legacyAmrap.satisfiesWorkRestCharacter).toBe(true);
    expect(legacyAmrap.isPreferredSupportedFormat).toBe(true);

    const powerSprint = getConditioningProfile('power_sprint')!;
    const intervalPower = evaluateProtocolProfileCoherence({
      profile: powerSprint,
      format: 'interval',
    })!;
    expect(intervalPower.selectedFormat).toBe('interval');
    expect(intervalPower.compatibility).toBe('partial_approximation');
    expect(intervalPower.satisfiesWorkRestCharacter).toBe(false);
    expect(intervalPower.engineCapabilityLimit).toBeNull();

    const legacyPowerForTime = evaluateProtocolProfileCoherence({
      profile: powerSprint,
      format: 'for_time',
    })!;
    expect(legacyPowerForTime.compatibility).toBe('incompatible');
    expect(legacyPowerForTime.satisfiesWorkRestCharacter).toBe(false);
  });
});

