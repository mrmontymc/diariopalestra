import { describe, expect, it } from 'vitest';
import {
  calculateBmrPerMin,
  calculateCardioCalories,
  calculateKeytelCalPerMin,
  calculateSessionCalories,
  filterHeartRateSamplesToIntervals,
  resolveMetconElapsedSec,
  resolveMetconExecutionStatus,
} from '../utils/calorieCalculator';
import type {
  CardioUserProfile,
  ExerciseVariant,
  HeartRateSample,
  WorkoutSessionLog,
} from '../types/workout';

const maleProfile: CardioUserProfile = {
  gender: 'uomo',
  weightKg: 75,
  heightCm: 175,
  age: 30,
};

const femaleProfile: CardioUserProfile = {
  gender: 'donna',
  weightKg: 58,
  heightCm: 165,
  age: 28,
};

const baseVariants: ExerciseVariant[] = [
  {
    id: 'squat_bilanciere',
    name: 'Squat Bilanciere',
    parentPattern: 'squat',
    category: 'fondamentale',
    muscleGroup: 'gambe',
    equipment: 'bilanciere',
    defaultUnit: 'kg',
    progressionRule: '',
    isDefaultInPdf: true,
  },
  {
    id: 'trazioni_sbarra',
    name: 'Trazioni alla sbarra',
    parentPattern: 'pullup',
    category: 'fondamentale',
    muscleGroup: 'dorso',
    equipment: 'sbarra',
    defaultUnit: 'ripetizioni',
    progressionRule: '',
    isDefaultInPdf: true,
  },
];

const makeEmptySession = (overrides: Partial<WorkoutSessionLog> = {}): WorkoutSessionLog => ({
  id: 'sess-1',
  routineId: 'routine-1',
  routineTitle: 'Test Session',
  date: '2026-11-27T10:00:00.000Z',
  startTime: 1_700_000_000_000,
  durationSec: 1800,
  completed: true,
  exerciseLogs: [],
  totalActualRestSec: 0,
  averageRestSec: 0,
  restPeriods: [],
  ...overrides,
});

const makeLinearSamples = (count: number, bpm: number, stepSec = 5): HeartRateSample[] =>
  Array.from({ length: count }, (_, idx) => ({
    timestamp: 1_700_000_000_000 + idx * stepSec * 1000,
    workoutSecond: idx * stepSec,
    bpm,
  }));

describe('calorieCalculator — BMR, Keytel e Cardio singolo', () => {
  it('calcola calculateBmrPerMin differenziando uomo/donna e rispettando il floor 0.65', () => {
    const bmrMale = calculateBmrPerMin(maleProfile);
    const bmrFemale = calculateBmrPerMin(femaleProfile);
    expect(bmrMale).toBeGreaterThan(bmrFemale);
    expect(bmrMale).toBeCloseTo((10 * 75 + 6.25 * 175 - 5 * 30 + 5) / 1440, 6);

    const tinyProfile: CardioUserProfile = { gender: 'donna', weightKg: 30, heightCm: 100, age: 95 };
    expect(calculateBmrPerMin(tinyProfile)).toBe(0.65);
  });

  it('calcola calculateKeytelCalPerMin per sesso e applica il floor basale 1.25 * BMR', () => {
    const maleAt150 = calculateKeytelCalPerMin(150, maleProfile);
    const femaleAt150 = calculateKeytelCalPerMin(150, femaleProfile);
    expect(maleAt150).toBeGreaterThan(femaleAt150);

    const lowBpmFloor = calculateKeytelCalPerMin(40, maleProfile);
    expect(lowBpmFloor).toBeCloseTo(calculateBmrPerMin(maleProfile) * 1.25, 6);
  });

  it('calcola calculateCardioCalories con FC valida (>30 e <240), fallback MET e durata nulla/negativa', () => {
    expect(calculateCardioCalories(0, 140, 'vogatore', maleProfile)).toBe(0);
    expect(calculateCardioCalories(-60, 140, 'vogatore', maleProfile)).toBe(0);

    const withHr = calculateCardioCalories(1800, 150, 'vogatore', maleProfile);
    const withLowValidHr = calculateCardioCalories(1800, 38, 'vogatore', maleProfile);
    const withNullHr = calculateCardioCalories(1800, null, 'vogatore', maleProfile);
    const withOutOfRangeLowHr = calculateCardioCalories(1800, 30, 'vogatore', maleProfile);
    const withOutOfRangeHighHr = calculateCardioCalories(1800, 240, 'vogatore', maleProfile);

    expect(withHr).toBeGreaterThan(0);
    expect(withLowValidHr).toBeGreaterThan(0);
    expect(withLowValidHr).not.toBe(withNullHr);
    expect(withNullHr).toBeGreaterThan(0);
    expect(withOutOfRangeLowHr).toBe(withNullHr);
    expect(withOutOfRangeHighHr).toBe(withNullHr);
    // Attività sconosciuta usa MET 7.5 (come vogatore)
    expect(calculateCardioCalories(1800, null, 'attività_sconosciuta', maleProfile)).toBe(withNullHr);
  });
});

describe('calorieCalculator — calculateSessionCalories', () => {
  it('restituisce 0 kcal e source "exercises" su sessione vuota o con sole serie non completate', () => {
    const empty = calculateSessionCalories(makeEmptySession(), baseVariants, maleProfile);
    expect(empty.totalKcal).toBe(0);
    expect(empty.completedSetsCount).toBe(0);
    expect(empty.source).toBe('exercises');

    const uncompleted = calculateSessionCalories(
      makeEmptySession({
        exerciseLogs: [
          {
            variantId: 'squat_bilanciere',
            variantName: 'Squat Bilanciere',
            isFondamentale: true,
            sets: [{ setNumber: 1, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: false }],
          },
        ],
      }),
      baseVariants,
      maleProfile
    );
    expect(uncompleted.totalKcal).toBe(0);
    expect(uncompleted.completedSetsCount).toBe(0);
  });

  it('stima la spesa di esercizi di forza e corpo libero in base alle serie completate', () => {
    const session = makeEmptySession({
      exerciseLogs: [
        {
          variantId: 'squat_bilanciere',
          variantName: 'Squat Bilanciere',
          isFondamentale: true,
          sets: [
            { setNumber: 1, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: true },
            { setNumber: 2, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: true },
          ],
        },
        {
          variantId: 'trazioni_sbarra',
          variantName: 'Trazioni alla sbarra',
          isFondamentale: true,
          sets: [
            { setNumber: 1, targetWeight: 0, actualWeight: 0, targetReps: 8, actualReps: 8, completed: true },
          ],
        },
      ],
    });

    const result = calculateSessionCalories(session, baseVariants, maleProfile);
    expect(result.completedSetsCount).toBe(3);
    expect(result.strengthKcal).toBeGreaterThan(0);
    expect(result.totalKcal).toBe(result.strengthKcal);
    expect(result.source).toBe('exercises');
  });

  it('calcola le calorie Metcon con durata registrata o fallback per round', () => {
    const withElapsed = calculateSessionCalories(
      makeEmptySession({
        metconLog: {
          title: 'AMRAP 10',
          type: 'amrap',
          movements: [{ name: 'Burpee', repsOrDist: '10' }],
          roundsCompleted: 5,
          partialReps: 4,
          elapsedTimeSec: 600,
          sensations: 'Intenso',
          rpe: 9,
        },
      }),
      baseVariants,
      maleProfile
    );
    expect(withElapsed.metconKcal).toBeGreaterThan(0);
    expect(withElapsed.totalKcal).toBe(withElapsed.metconKcal);

    const withFallbackCap = calculateSessionCalories(
      makeEmptySession({
        metconLog: {
          title: 'AMRAP',
          type: 'amrap',
          movements: [{ name: 'Kettlebell Swing', repsOrDist: '15' }],
          roundsCompleted: 4,
          partialReps: 0,
          elapsedTimeSec: 0,
          timeCapSec: 720,
          sensations: '',
        },
      }),
      baseVariants,
      maleProfile
    );
    expect(withFallbackCap.metconKcal).toBeGreaterThan(0);
  });

  it('dà precedenza a cardioLiveState su cardioLog e rispetta cardioLog.caloriesKcal se presente', () => {
    const withLive = calculateSessionCalories(
      makeEmptySession({
        cardioLiveState: {
          status: 'running',
          equipment: 'vogatore',
          mode: 'steady',
          targetDurationSec: 1200,
          elapsedSec: 600,
          caloriesKcal: 0,
        },
        cardioLog: {
          equipment: 'vogatore',
          durationMin: 30,
          caloriesKcal: 400,
          sensations: '',
        },
      }),
      baseVariants,
      maleProfile
    );
    expect(withLive.cardioKcal).toBe(calculateCardioCalories(600, undefined, 'vogatore', maleProfile));

    const withDirectLog = calculateSessionCalories(
      makeEmptySession({
        cardioLog: {
          equipment: 'vogatore',
          durationMin: 20,
          caloriesKcal: 245,
          sensations: 'Costante',
        },
      }),
      baseVariants,
      maleProfile
    );
    expect(withDirectLog.cardioKcal).toBe(245);
  });

  it('integra campioni cardiaci in modalità heart_rate e hybrid senza secondo fittizio', () => {
    const denseSamples = makeLinearSamples(25, 145, 5); // 24 intervalli da 5s = 120s esatti
    const cardioStandalone = calculateSessionCalories(
      makeEmptySession({
        routineId: 'cardio_standalone',
        durationSec: 120,
        cardioLog: { equipment: 'vogatore', durationMin: 2, sensations: '' },
        heartRateData: { avgBpm: 145, maxBpm: 155, minBpm: 130, samples: denseSamples },
      }),
      baseVariants,
      maleProfile
    );
    expect(cardioStandalone.source).toBe('heart_rate');
    expect(cardioStandalone.hrMonitoredSec).toBe(120);
    expect(cardioStandalone.avgBpmUsed).toBe(145);
    expect(cardioStandalone.totalKcal).toBe(cardioStandalone.hrMeasuredKcal);

    const hybridStrength = calculateSessionCalories(
      makeEmptySession({
        durationSec: 1200,
        exerciseLogs: [
          {
            variantId: 'squat_bilanciere',
            variantName: 'Squat Bilanciere',
            isFondamentale: true,
            sets: Array.from({ length: 4 }, (_, i) => ({
              setNumber: i + 1,
              targetWeight: 100,
              actualWeight: 100,
              targetReps: 5,
              actualReps: 5,
              completed: true,
            })),
          },
        ],
      }),
      baseVariants,
      maleProfile,
      { isConnected: true, samples: denseSamples }
    );
    expect(hybridStrength.source).toBe('hybrid');
    expect(hybridStrength.hrMeasuredKcal).toBeGreaterThan(0);
    expect(hybridStrength.totalKcal).toBeGreaterThan(hybridStrength.hrMeasuredKcal);
  });

  it('esclude i campioni e le sessioni contrassegnate isSimulated dal calcolo calorico HR reale', () => {
    const simulatedSamples = makeLinearSamples(20, 150, 5);
    const simulatedSession = calculateSessionCalories(
      makeEmptySession({
        routineId: 'cardio_standalone',
        durationSec: 95,
        cardioLog: { equipment: 'vogatore', durationMin: 1.5, sensations: '' },
        heartRateData: {
          avgBpm: 150,
          maxBpm: 150,
          minBpm: 150,
          samples: simulatedSamples,
          isSimulated: true,
        },
      }),
      baseVariants,
      maleProfile
    );
    expect(simulatedSession.hrMonitoredSec).toBe(0);
    expect(simulatedSession.hrMeasuredKcal).toBe(0);
    expect(simulatedSession.avgBpmUsed).toBeUndefined();
    expect(simulatedSession.source).toBe('exercises');

    const withLiveSimulated = calculateSessionCalories(
      makeEmptySession({
        routineId: 'cardio_standalone',
        durationSec: 120,
        cardioLog: { equipment: 'vogatore', durationMin: 2, sensations: '' },
      }),
      baseVariants,
      maleProfile,
      {
        isConnected: true,
        isSimulated: true,
        currentBpm: 160,
        avgBpm: 155,
        samples: simulatedSamples.map(s => ({ ...s, isSimulated: true })),
      }
    );
    expect(withLiveSimulated.hrMonitoredSec).toBe(0);
    expect(withLiveSimulated.hrMeasuredKcal).toBe(0);
    expect(withLiveSimulated.avgBpmUsed).toBeUndefined();
    expect(withLiveSimulated.source).toBe('exercises');

    const mixedStoredSamples: HeartRateSample[] = [
      ...makeLinearSamples(5, 175, 5).map(s => ({ ...s, isSimulated: true })),
      ...makeLinearSamples(5, 130, 5).map((s, idx) => ({
        ...s,
        timestamp: 1_700_000_100_000 + idx * 5000,
        isSimulated: false,
      })),
    ];
    const mixedSession = calculateSessionCalories(
      makeEmptySession({
        routineId: 'cardio_standalone',
        durationSec: 120,
        cardioLog: { equipment: 'vogatore', durationMin: 2, sensations: '' },
        heartRateData: {
          avgBpm: 153,
          maxBpm: 175,
          minBpm: 130,
          samples: mixedStoredSamples,
          isSimulated: false,
        },
      }),
      baseVariants,
      maleProfile
    );
    expect(mixedSession.avgBpmUsed).toBe(130);
    expect(mixedSession.hrMonitoredSec).toBe(20);
    expect(mixedSession.source).toBe('hybrid');
  });

  it('non estrapola mai 1 singolo campione o live scalar BPM su tutta la durata della seduta', () => {
    const singleStored = calculateSessionCalories(
      makeEmptySession({
        routineId: 'cardio_standalone',
        durationSec: 1800,
        cardioLog: { equipment: 'vogatore', durationMin: 30, sensations: '' },
        heartRateData: {
          avgBpm: 165,
          maxBpm: 165,
          minBpm: 165,
          samples: makeLinearSamples(1, 165, 1),
          isSimulated: false,
        },
      }),
      baseVariants,
      maleProfile
    );
    expect(singleStored.hrMonitoredSec).toBe(0);
    expect(singleStored.hrMeasuredKcal).toBe(0);
    expect(singleStored.avgBpmUsed).toBeUndefined();
    expect(singleStored.source).toBe('exercises');
    expect(singleStored.totalKcal).toBe(calculateCardioCalories(1800, undefined, 'vogatore', maleProfile));

    const singleLiveNoSamples = calculateSessionCalories(
      makeEmptySession({
        routineId: 'cardio_standalone',
        durationSec: 1800,
        cardioLog: { equipment: 'vogatore', durationMin: 30, sensations: '' },
      }),
      baseVariants,
      maleProfile,
      {
        isConnected: true,
        isSimulated: false,
        currentBpm: 165,
        avgBpm: 165,
        samples: [],
      }
    );
    expect(singleLiveNoSamples.hrMonitoredSec).toBe(0);
    expect(singleLiveNoSamples.source).toBe('exercises');
    expect(singleLiveNoSamples.avgBpmUsed).toBeUndefined();
  });

  it('gestisce gap > 10s, timestamp fuori ordine senza mutazione, duplicati e soglia unificata 31..45 BPM', () => {
    const unsortedWithGapAndDup: HeartRateSample[] = [
      { timestamp: 1_700_000_030_000, workoutSecond: 30, bpm: 150 },
      { timestamp: 1_700_000_000_000, workoutSecond: 0, bpm: 40 }, // valido (>30) -> 6s a 40 bpm
      { timestamp: 1_700_000_006_000, workoutSecond: 6, bpm: 140 },
      { timestamp: 1_700_000_006_000, workoutSecond: 6, bpm: 180 }, // duplicato delta 0 -> ignorato
      // gap 24s tra 6_000 e 30_000 (> MAX_VALID_SAMPLE_GAP_MS) -> escluso
      { timestamp: 1_700_000_036_000, workoutSecond: 36, bpm: 150 }, // 6s a 150 bpm
    ];
    const snapshotTimestamps = unsortedWithGapAndDup.map(s => s.timestamp);

    const res = calculateSessionCalories(
      makeEmptySession({
        routineId: 'cardio_standalone',
        durationSec: 120,
        cardioLog: { equipment: 'vogatore', durationMin: 2, sensations: '' },
        heartRateData: { avgBpm: 140, maxBpm: 180, minBpm: 40, samples: unsortedWithGapAndDup },
      }),
      baseVariants,
      maleProfile
    );

    expect(unsortedWithGapAndDup.map(s => s.timestamp)).toEqual(snapshotTimestamps);
    expect(res.hrMonitoredSec).toBe(12); // 6s + 6s, senza delta da duplicato né dal gap > 10s
    expect(res.source).toBe('hybrid'); // 12s su 120s = 10% < 80%
  });

  it('esclude attività con executionStatus planned o skipped ma preserva record legacy senza executionStatus', () => {
    const plannedOnly = calculateSessionCalories(
      makeEmptySession({
        cardioLog: {
          equipment: 'vogatore',
          durationMin: 30,
          caloriesKcal: 280,
          sensations: '',
          executionStatus: 'planned',
        },
        metconLog: {
          title: 'AMRAP',
          type: 'amrap',
          movements: [{ name: 'Burpee', repsOrDist: '10' }],
          roundsCompleted: 4,
          partialReps: 0,
          elapsedTimeSec: 480,
          sensations: '',
          executionStatus: 'skipped',
        },
      }),
      baseVariants,
      maleProfile
    );
    expect(plannedOnly.cardioKcal).toBe(0);
    expect(plannedOnly.metconKcal).toBe(0);
    expect(plannedOnly.totalKcal).toBe(0);

    const legacyWithoutStatus = calculateSessionCalories(
      makeEmptySession({
        cardioLog: {
          equipment: 'vogatore',
          durationMin: 20,
          caloriesKcal: 210,
          sensations: 'Legacy',
        },
      }),
      baseVariants,
      maleProfile
    );
    expect(legacyWithoutStatus.cardioKcal).toBe(210);
    expect(legacyWithoutStatus.totalKcal).toBe(210);
  });

  it('C.1.1: cardio_standalone con lavoro nullo/skipped restituisce sempre 0 kcal anche con campioni BLE presenti', () => {
    const hrSamples = makeLinearSamples(15, 148, 5);
    const skippedStandalone = calculateSessionCalories(
      makeEmptySession({
        routineId: 'cardio_standalone',
        durationSec: 0,
        cardioLog: {
          equipment: 'vogatore',
          durationMin: 0,
          caloriesKcal: 0,
          sensations: 'Saltata',
          executionStatus: 'skipped',
        },
        heartRateData: {
          avgBpm: 148,
          maxBpm: 155,
          minBpm: 140,
          samples: hrSamples,
        },
      }),
      baseVariants,
      maleProfile
    );
    expect(skippedStandalone.totalKcal).toBe(0);
    expect(skippedStandalone.hrMeasuredKcal).toBe(0);
    expect(skippedStandalone.hrMonitoredSec).toBe(0);
    expect(skippedStandalone.source).toBe('exercises');
    expect(skippedStandalone.avgBpmUsed).toBeUndefined();
  });

  it('C.1.1: filterHeartRateSamplesToIntervals e scopedIntervals isolano i campioni attivi escludendo pause e pre/post cardio', () => {
    const t0 = 1_700_000_000_000;
    const samples: HeartRateSample[] = [
      // pre-cardio (forza): t0 + 0..20s @ 105 bpm
      { timestamp: t0 + 0, workoutSecond: 0, bpm: 105 },
      { timestamp: t0 + 10_000, workoutSecond: 10, bpm: 105 },
      // intervallo attivo 1: t0 + 30s..50s @ 160 bpm (20s)
      { timestamp: t0 + 30_000, workoutSecond: 30, bpm: 160 },
      { timestamp: t0 + 35_000, workoutSecond: 35, bpm: 160 },
      { timestamp: t0 + 40_000, workoutSecond: 40, bpm: 160 },
      { timestamp: t0 + 45_000, workoutSecond: 45, bpm: 160 },
      { timestamp: t0 + 50_000, workoutSecond: 50, bpm: 160 },
      // pausa: t0 + 55s..75s @ 92 bpm
      { timestamp: t0 + 55_000, workoutSecond: 55, bpm: 92 },
      { timestamp: t0 + 65_000, workoutSecond: 65, bpm: 92 },
      { timestamp: t0 + 75_000, workoutSecond: 75, bpm: 92 },
      // intervallo attivo 2: t0 + 80s..100s @ 165 bpm (20s)
      { timestamp: t0 + 80_000, workoutSecond: 80, bpm: 165 },
      { timestamp: t0 + 85_000, workoutSecond: 85, bpm: 165 },
      { timestamp: t0 + 90_000, workoutSecond: 90, bpm: 165 },
      { timestamp: t0 + 95_000, workoutSecond: 95, bpm: 165 },
      { timestamp: t0 + 100_000, workoutSecond: 100, bpm: 165 },
      // post-cardio: t0 + 120s @ 100 bpm
      { timestamp: t0 + 120_000, workoutSecond: 120, bpm: 100 },
    ];
    const intervals = [
      { startMs: t0 + 30_000, endMs: t0 + 50_000 },
      { startMs: t0 + 80_000, endMs: t0 + 100_000 },
    ];

    const filtered = filterHeartRateSamplesToIntervals(samples, intervals);
    expect(filtered).toHaveLength(10);
    expect(filtered.every(s => s.bpm >= 160)).toBe(true);

    const res = calculateSessionCalories(
      makeEmptySession({
        routineId: 'cardio_standalone',
        durationSec: 40,
        cardioLiveState: {
          status: 'paused',
          equipment: 'vogatore',
          mode: 'steady',
          targetDurationSec: 1200,
          elapsedSec: 40,
          activeIntervals: intervals,
          caloriesKcal: 0,
        },
        heartRateData: { avgBpm: 130, maxBpm: 165, minBpm: 92, samples },
      }),
      baseVariants,
      maleProfile
    );
    expect(res.hrMonitoredSec).toBe(40);
    expect(res.avgBpmUsed).toBe(163);
    expect(res.source).toBe('heart_rate');
  });

  it('C.1.1: resolveMetconElapsedSec e resolveMetconExecutionStatus gestiscono timer attivo, free mode ed EMOM', () => {
    const t0 = 1_700_000_000_000;
    // Active timer EMOM con 2 movimenti * 3 giri * 60s = 360s, senza aver premuto Pausa
    const runningEmom = {
      title: 'EMOM Test',
      type: 'emom' as const,
      movements: [
        { name: 'Swing', repsOrDist: '12' },
        { name: 'Burpee', repsOrDist: '10' },
      ],
      roundsCompleted: 0,
      partialReps: 0,
      elapsedTimeSec: 0,
      activeTimerStartedAt: t0,
      targetRounds: 3,
      emomIntervalSec: 60,
      sensations: '',
      executionStatus: 'started' as const,
    };
    expect(resolveMetconElapsedSec(runningEmom, t0 + 95_000)).toBe(95);
    expect(resolveMetconExecutionStatus(runningEmom, t0 + 95_000)).toBe('started');
    expect(resolveMetconExecutionStatus(runningEmom, t0 + 360_000)).toBe('completed');

    // Free timer non viene troncato da un timeCapSec residuo e resta 'started' finché non chiuso esplicitamente
    const freeTimer = {
      title: 'Free Circuit',
      type: 'free' as const,
      movements: [{ name: 'Push-up', repsOrDist: '15' }],
      roundsCompleted: 0,
      partialReps: 0,
      elapsedTimeSec: 120,
      activeTimerStartedAt: t0,
      timeCapSec: 60,
      sensations: '',
      executionStatus: 'started' as const,
    };
    expect(resolveMetconElapsedSec(freeTimer, t0 + 600_000)).toBe(720);
    expect(resolveMetconExecutionStatus(freeTimer, t0 + 600_000)).toBe('started');
  });
});
