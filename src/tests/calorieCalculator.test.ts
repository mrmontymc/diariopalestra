import { describe, expect, it } from 'vitest';
import {
  calculateBmrPerMin,
  calculateCardioCalories,
  calculateKeytelCalPerMin,
  calculateSessionCalories,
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

  it('calcola calculateCardioCalories con FC valida, fallback MET e durata nulla/negativa', () => {
    expect(calculateCardioCalories(0, 140, 'vogatore', maleProfile)).toBe(0);
    expect(calculateCardioCalories(-60, 140, 'vogatore', maleProfile)).toBe(0);

    const withHr = calculateCardioCalories(1800, 150, 'vogatore', maleProfile);
    const withNullHr = calculateCardioCalories(1800, null, 'vogatore', maleProfile);
    const withOutOfRangeLowHr = calculateCardioCalories(1800, 40, 'vogatore', maleProfile);
    const withOutOfRangeHighHr = calculateCardioCalories(1800, 250, 'vogatore', maleProfile);

    expect(withHr).toBeGreaterThan(0);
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

  it('integra campioni cardiaci in modalità heart_rate e hybrid', () => {
    const denseSamples = makeLinearSamples(25, 145, 5); // 24 intervalli da 5s = 120s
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
    expect(cardioStandalone.hrMonitoredSec).toBe(121);
    expect(cardioStandalone.avgBpmUsed).toBe(145);
    expect(cardioStandalone.totalKcal).toBe(Math.max(cardioStandalone.hrMeasuredKcal, cardioStandalone.cardioKcal));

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
    expect(mixedSession.source).toBe('heart_rate');
  });
});
