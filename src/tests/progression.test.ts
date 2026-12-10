import { describe, expect, it } from 'vitest';
import { estimate1RM, evaluateProgression } from '../utils/progression';
import type { ExerciseVariant, SetEntry } from '../types/workout';

const makeVariant = (overrides: Partial<ExerciseVariant> = {}): ExerciseVariant => ({
  id: 'squat_bilanciere',
  name: 'Squat Bilanciere',
  parentPattern: 'squat',
  category: 'fondamentale',
  muscleGroup: 'gambe',
  equipment: 'bilanciere',
  defaultUnit: 'kg',
  progressionRule: '',
  isDefaultInPdf: true,
  ...overrides,
});

const makeSets = (count: number, actualReps: number, targetReps = 5, completed = true): SetEntry[] =>
  Array.from({ length: count }, (_, idx) => ({
    setNumber: idx + 1,
    targetWeight: 100,
    actualWeight: 100,
    targetReps,
    actualReps,
    completed,
  }));

describe('utils/progression — estimate1RM e evaluateProgression', () => {
  it('calcola estimate1RM arrotondato a 0.1 kg e restituisce 0 con input non validi', () => {
    expect(estimate1RM(0, 5)).toBe(0);
    expect(estimate1RM(100, 0)).toBe(0);
    expect(estimate1RM(100, 1)).toBe(100);
    expect(estimate1RM(100, 10)).toBe(133.3);
    // Rilievo documentato per fase successiva: rispetto a progressionPrograms.ts (cap a 15 reps, step 0.5 kg),
    // qui reps > 15 non ha cap e usa arrotondamento 0.1 kg.
    expect(estimate1RM(100, 20)).toBe(166.7);
  });

  it('restituisce null se non ci sono serie o nessuna serie è completata', () => {
    expect(evaluateProgression(makeVariant(), [], 100)).toBeNull();
    expect(evaluateProgression(makeVariant(), makeSets(4, 5, 5, false), 100)).toBeNull();
  });

  it('emette allerta affaticamento sui fondamentali dopo 2 cali consecutivi', () => {
    const res = evaluateProgression(makeVariant(), makeSets(4, 3, 5), 100, 2);
    expect(res?.type).toBe('fatigue_warning');
    expect(res?.suggestedWeightChangeKg).toBe(0);
  });

  it('suggerisce incremento sui fondamentali (4x5), trazioni (4x8), metabolici (4x12) e braccia (3 serie)', () => {
    const squatUp = evaluateProgression(makeVariant(), makeSets(4, 5, 5), 100);
    expect(squatUp?.type).toBe('increase');
    expect(squatUp?.suggestedWeightChangeKg).toBe(2.5);
    expect(squatUp?.newSuggestedWeightKg).toBe(102.5);

    const thrustUp = evaluateProgression(
      makeVariant({ id: 'hip_thrust', parentPattern: 'thrust' }),
      makeSets(4, 5, 5),
      120
    );
    expect(thrustUp?.suggestedWeightChangeKg).toBe(5);

    const pullupUp = evaluateProgression(
      makeVariant({ id: 'trazioni', parentPattern: 'pullup', equipment: 'sbarra' }),
      makeSets(4, 8, 8),
      0
    );
    expect(pullupUp?.type).toBe('increase');
    expect(pullupUp?.newSuggestedWeightKg).toBe(2.5);

    const kbUp = evaluateProgression(
      makeVariant({ id: 'kb_swing', category: 'metabolico', equipment: 'kettlebell', parentPattern: 'swing' }),
      makeSets(4, 12, 12),
      20
    );
    expect(kbUp?.suggestedWeightChangeKg).toBe(4);

    const armsUp = evaluateProgression(
      makeVariant({ id: 'curl', category: 'braccia', parentPattern: 'biceps' }),
      makeSets(3, 12, 12),
      14
    );
    expect(armsUp?.suggestedWeightChangeKg).toBe(1.25);
  });

  it('suggerisce mantenimento se le ripetizioni target non vengono raggiunte', () => {
    const hold = evaluateProgression(makeVariant(), makeSets(4, 3, 5), 100);
    expect(hold?.type).toBe('maintain');
    expect(hold?.suggestedWeightChangeKg).toBe(0);
    expect(hold?.newSuggestedWeightKg).toBe(100);
  });

  it('C8.2-C.1: actualReps o actualWeight mancanti (null/undefined/NaN) non vengono mai trattati come 0 né raggiungono il target', () => {
    // 1. Fondamentale con actualReps: null su un set (anche con targetReps: 0!)
    const missingRepsFondamentale: SetEntry[] = [
      { setNumber: 1, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: true },
      { setNumber: 2, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: true },
      { setNumber: 3, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: true },
      { setNumber: 4, targetWeight: 100, actualWeight: 100, targetReps: 0, actualReps: null, completed: true }
    ];
    const resMissingReps = evaluateProgression(makeVariant(), missingRepsFondamentale, 100);
    expect(resMissingReps?.type).toBe('maintain');
    expect(resMissingReps?.suggestedWeightChangeKg).toBe(0);

    // 2. Fondamentale con actualWeight: null nonostante actualReps: 5
    const missingWeightFondamentale: SetEntry[] = [
      { setNumber: 1, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: true },
      { setNumber: 2, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: true },
      { setNumber: 3, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: true },
      { setNumber: 4, targetWeight: 100, actualWeight: null, targetReps: 5, actualReps: 5, completed: true }
    ];
    expect(evaluateProgression(makeVariant(), missingWeightFondamentale, 100)?.type).toBe('maintain');

    // 3. Trazioni BW con actualReps: undefined o NaN
    const pullupVar = makeVariant({ id: 'trazioni_sbarra', parentPattern: 'pullup', equipment: 'sbarra' });
    const missingPullupSets: SetEntry[] = [
      { setNumber: 1, targetWeight: 0, actualWeight: 0, targetReps: 8, actualReps: 8, completed: true },
      { setNumber: 2, targetWeight: 0, actualWeight: 0, targetReps: 8, actualReps: 8, completed: true },
      { setNumber: 3, targetWeight: 0, actualWeight: 0, targetReps: 8, actualReps: 8, completed: true },
      { setNumber: 4, targetWeight: 0, actualWeight: 0, targetReps: 8, actualReps: undefined, completed: true }
    ];
    expect(evaluateProgression(pullupVar, missingPullupSets, 0)?.type).toBe('maintain');

    // 4. Metabolico e Braccia con targetReps: 0 / actualReps: NaN / actualWeight: null
    const metabVar = makeVariant({ id: 'kb_swing', category: 'metabolico', equipment: 'kettlebell', parentPattern: 'swing' });
    expect(
      evaluateProgression(
        metabVar,
        makeSets(4, Number.NaN, 12),
        20
      )?.type
    ).toBe('maintain');

    const armsVar = makeVariant({ id: 'curl', category: 'braccia', parentPattern: 'biceps' });
    const zeroTargetNullRepsArms: SetEntry[] = [
      { setNumber: 1, targetWeight: 14, actualWeight: 14, targetReps: 0, actualReps: null, completed: true },
      { setNumber: 2, targetWeight: 14, actualWeight: 14, targetReps: 0, actualReps: 12, completed: true },
      { setNumber: 3, targetWeight: 14, actualWeight: 14, targetReps: 0, actualReps: 12, completed: true }
    ];
    expect(evaluateProgression(armsVar, zeroTargetNullRepsArms, 14)?.type).toBe('maintain');

    // 5. Explicit 0 actualReps su fondamentale -> maintain valido senza eccezioni
    expect(evaluateProgression(makeVariant(), makeSets(4, 0, 5), 100)?.type).toBe('maintain');

    // 6. currentWeightKg non finito non produce NaN in newSuggestedWeightKg
    const nanWeightRes = evaluateProgression(makeVariant(), makeSets(4, 5, 5), Number.NaN);
    expect(nanWeightRes?.type).toBe('maintain');
    expect(nanWeightRes?.newSuggestedWeightKg).toBeUndefined();
  });
});
