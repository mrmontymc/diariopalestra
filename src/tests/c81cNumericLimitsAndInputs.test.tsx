// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { ThemeProvider } from '../context/ThemeContext';
import { WorkoutProvider, useWorkout } from '../context/WorkoutContext';
import { HeartRateProvider } from '../context/HeartRateContext';
import { ActiveWorkoutView } from '../components/ActiveWorkoutView';
import { WeightTrackingView } from '../components/WeightTrackingView';
import { VariantSelectorModal } from '../components/VariantSelectorModal';
import { RoutineEditorModal } from '../components/RoutineEditorModal';
import { MetconWorkspaceModal } from '../components/MetconWorkspaceModal';
import { EditableNumberInput } from '../components/EditableNumberInput';
import { INITIAL_EXERCISE_VARIANTS } from '../data/defaultVariants';
import { STORAGE_KEYS } from '../utils/storagePersistence';
import {
  METRIC_LIMITS,
  clampNumericValue,
  getExerciseSetInputConstraints,
  getInitialTargetInputConstraints,
  getVariantStepInputConstraints,
  stepNumericValue
} from '../utils/numericInputRules';
import type {
  ExerciseVariant,
  MetconResultLog,
  WorkoutRoutine,
  WorkoutSessionLog
} from '../types/workout';

function renderWithProviders(ui: React.ReactElement) {
  return render(
    <ThemeProvider>
      <WorkoutProvider>
        <HeartRateProvider>{ui}</HeartRateProvider>
      </WorkoutProvider>
    </ThemeProvider>
  );
}

function getVariant(id: string): ExerciseVariant {
  const found = INITIAL_EXERCISE_VARIANTS.find(v => v.id === id);
  if (!found) throw new Error(`Missing variant ${id}`);
  return found;
}

function makeActiveSession(exerciseLogs: WorkoutSessionLog['exerciseLogs']): WorkoutSessionLog {
  return {
    id: 'sess_c81c_active',
    routineId: 'r_c81c',
    routineTitle: 'Seduta C.8.1-C Test',
    dayKey: 'lun',
    date: '2026-12-09T10:00:00.000Z',
    startTime: Date.parse('2026-12-09T10:00:00.000Z'),
    durationSec: 0,
    completed: false,
    exerciseLogs,
    totalActualRestSec: 0,
    averageRestSec: 0,
    restPeriods: []
  };
}

function makeRoutine(): WorkoutRoutine {
  return {
    id: 'routine_c81c_test',
    title: 'Routine Test C.8.1-C',
    dayLabel: 'Lunedì',
    dayKey: 'lun',
    orderCode: 'A',
    subtitle: 'Test routine',
    description: 'Routine di test per C.8.1-C',
    superSets: [],
    standaloneExercises: [],
    metcon: {
      id: 'metcon_c81c_test',
      title: 'Metcon Base',
      type: 'amrap',
      durationSec: 600,
      timeCapSec: 600,
      targetRounds: 5,
      instructions: 'Costante',
      movements: [
        { name: 'RowErg', repsOrDist: '500m', distanceMeters: 500 },
        { name: 'Thruster', repsOrDist: '10 reps', weightKg: 40 }
      ]
    }
  };
}

describe('FASE C.8.1-C — Limiti numerici e integrità degli input (C81-06 & C81-07)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.parse('2026-12-09T12:00:00.000Z'));
    window.localStorage.clear();
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it('1. Limiti min rispettati: EditableNumberInput rifiuta segno meno con min>=0 e clampa sotto min al blur', () => {
    const onChange = vi.fn();
    render(
      <EditableNumberInput
        min={0}
        max={500}
        allowDecimal={true}
        value={10}
        onChange={onChange}
        ariaLabel="Carico test min"
      />
    );

    const input = screen.getByLabelText('Carico test min') as HTMLInputElement;
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '-' } });
    expect(input.value).toBe('10');

    // Con min = 1, inserire 0 viene clampato a 1 al blur (componente controllato)
    cleanup();
    const onChangeMin1 = vi.fn();
    const ControlledMin1 = () => {
      const [val, setVal] = React.useState(5);
      return (
        <EditableNumberInput
          min={1}
          max={200}
          value={val}
          onChange={next => {
            setVal(next);
            onChangeMin1(next);
          }}
          ariaLabel="Ripetizioni min 1"
        />
      );
    };
    render(<ControlledMin1 />);
    const inputMin1 = screen.getByLabelText('Ripetizioni min 1') as HTMLInputElement;
    fireEvent.focus(inputMin1);
    fireEvent.change(inputMin1, { target: { value: '0' } });
    fireEvent.blur(inputMin1);
    expect(onChangeMin1).toHaveBeenLastCalledWith(1);
    expect(inputMin1.value).toBe('1');
  });

  it('2. Limiti max differenziati per metrica: kg=500, metri=50000, calorie=3000, secondi=3600, ripetizioni/s/i=200', () => {
    const kg = getExerciseSetInputConstraints({ variant: getVariant('back_squat'), isFondamentale: true });
    const kgLato = getExerciseSetInputConstraints({ variant: getVariant('panca_manubri'), isFondamentale: false });
    const metri = getExerciseSetInputConstraints({ variant: getVariant('vogatore_metcon'), isFondamentale: false });
    const calorie = getExerciseSetInputConstraints({ variant: getVariant('air_bike'), isFondamentale: false });
    const secondi = getExerciseSetInputConstraints({ variant: getVariant('plank_isometrico'), isFondamentale: false });
    const rip = getExerciseSetInputConstraints({ variant: getVariant('wall_ball'), isFondamentale: false });

    expect(kg.primary).toMatchObject({ min: 0, max: 500, allowDecimal: true });
    expect(kgLato.primary).toMatchObject({ min: 0, max: 500, allowDecimal: true });
    expect(metri.primary).toMatchObject({ min: 0, max: 50000, allowDecimal: false, step: 50 });
    expect(calorie.primary).toMatchObject({ min: 0, max: 3000, allowDecimal: false, step: 5 });
    expect(secondi.secondary).toMatchObject({ min: 0, max: 3600, allowDecimal: false });
    expect(rip.secondary).toMatchObject({ min: 0, max: 200, allowDecimal: false });
    expect(metri.secondary).toMatchObject({ min: 0, max: 200, allowDecimal: false });
    expect(calorie.secondary).toMatchObject({ min: 0, max: 200, allowDecimal: false });
  });

  it('3. Superamento max via input manuale viene clampato in ActiveWorkoutView e WeightTrackingView', () => {
    const activeSession = makeActiveSession([
      {
        variantId: 'back_squat',
        variantName: 'Back squat',
        isFondamentale: true,
        isStandalone: true,
        sets: [{ setNumber: 1, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: false }]
      },
      {
        variantId: 'vogatore_metcon',
        variantName: 'Vogatore Concept2 (RowErg)',
        isFondamentale: false,
        isStandalone: true,
        sets: [{ setNumber: 1, targetWeight: 500, actualWeight: 500, targetReps: 1, actualReps: 1, completed: false }]
      },
      {
        variantId: 'air_bike',
        variantName: 'Air bike (Echo / Assault Bike)',
        isFondamentale: false,
        isStandalone: true,
        sets: [{ setNumber: 1, targetWeight: 20, actualWeight: 20, targetReps: 1, actualReps: 1, completed: false }]
      },
      {
        variantId: 'plank_isometrico',
        variantName: 'Plank (a terra o zavorrato)',
        isFondamentale: false,
        isStandalone: true,
        sets: [{ setNumber: 1, targetWeight: 0, actualWeight: 0, targetReps: 45, actualReps: 45, completed: false }]
      }
    ]);
    window.localStorage.setItem(STORAGE_KEYS.ACTIVE_SESSION, JSON.stringify(activeSession));

    let ctx!: ReturnType<typeof useWorkout>;
    const Probe = () => {
      ctx = useWorkout();
      return <ActiveWorkoutView />;
    };
    renderWithProviders(<Probe />);

    // Back squat -> 750 clampato a 500
    const squatInput = screen.getByLabelText('Carico Back squat in kg') as HTMLInputElement;
    fireEvent.focus(squatInput);
    fireEvent.change(squatInput, { target: { value: '750' } });
    fireEvent.blur(squatInput);
    expect(ctx.activeSession!.exerciseLogs[0].sets[0].actualWeight).toBe(500);
    expect(squatInput.value).toBe('500');

    // Vogatore -> 60000 clampato a 50000
    fireEvent.click(screen.getAllByRole('button', { name: /Vogatore Concept2/i })[0]);
    const rowInput = screen.getByLabelText('Carico Vogatore Concept2 (RowErg) in m') as HTMLInputElement;
    fireEvent.focus(rowInput);
    fireEvent.change(rowInput, { target: { value: '60000' } });
    fireEvent.blur(rowInput);
    expect(ctx.activeSession!.exerciseLogs[1].sets[0].actualWeight).toBe(50000);

    // Air bike -> 4500 clampato a 3000
    fireEvent.click(screen.getAllByRole('button', { name: /Air bike/i })[0]);
    const bikeInput = screen.getByLabelText('Carico Air bike (Echo / Assault Bike) in cal') as HTMLInputElement;
    fireEvent.focus(bikeInput);
    fireEvent.change(bikeInput, { target: { value: '4500' } });
    fireEvent.blur(bikeInput);
    expect(ctx.activeSession!.exerciseLogs[2].sets[0].actualWeight).toBe(3000);

    // Plank -> durata 4200 clampata a 3600
    fireEvent.click(screen.getAllByRole('button', { name: /Plank/i })[0]);
    const plankDurInput = screen.getByLabelText('Durata (secondi)') as HTMLInputElement;
    fireEvent.focus(plankDurInput);
    fireEvent.change(plankDurInput, { target: { value: '4200' } });
    fireEvent.blur(plankDurInput);
    expect(ctx.activeSession!.exerciseLogs[3].sets[0].actualReps).toBe(3600);
  });

  it('4. Superamento max via pulsante + viene clampato al massimo consentito in ActiveWorkoutView e WeightTrackingView', () => {
    const activeSession = makeActiveSession([
      {
        variantId: 'back_squat',
        variantName: 'Back squat',
        isFondamentale: true,
        isStandalone: true,
        sets: [{ setNumber: 1, targetWeight: 499, actualWeight: 499, targetReps: 200, actualReps: 200, completed: false }]
      },
      {
        variantId: 'vogatore_metcon',
        variantName: 'Vogatore Concept2 (RowErg)',
        isFondamentale: false,
        isStandalone: true,
        sets: [{ setNumber: 1, targetWeight: 49975, actualWeight: 49975, targetReps: 1, actualReps: 1, completed: false }]
      },
      {
        variantId: 'air_bike',
        variantName: 'Air bike (Echo / Assault Bike)',
        isFondamentale: false,
        isStandalone: true,
        sets: [{ setNumber: 1, targetWeight: 2998, actualWeight: 2998, targetReps: 1, actualReps: 1, completed: false }]
      }
    ]);
    window.localStorage.setItem(STORAGE_KEYS.ACTIVE_SESSION, JSON.stringify(activeSession));

    let ctx!: ReturnType<typeof useWorkout>;
    const Probe = () => {
      ctx = useWorkout();
      return <ActiveWorkoutView />;
    };
    renderWithProviders(<Probe />);

    // Back squat: 499 + 2.5 -> clamp 500; reps 200 + 1 -> clamp 200
    fireEvent.click(screen.getByRole('button', { name: 'Aumenta peso' }));
    fireEvent.click(screen.getByRole('button', { name: 'Aumenta ripetizioni' }));
    expect(ctx.activeSession!.exerciseLogs[0].sets[0].actualWeight).toBe(500);
    expect(ctx.activeSession!.exerciseLogs[0].sets[0].actualReps).toBe(200);

    // Vogatore: 49975 + 50 -> clamp 50000
    fireEvent.click(screen.getAllByRole('button', { name: /Vogatore Concept2/i })[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Aumenta peso' }));
    expect(ctx.activeSession!.exerciseLogs[1].sets[0].actualWeight).toBe(50000);

    // Air bike: 2998 + 5 -> clamp 3000
    fireEvent.click(screen.getAllByRole('button', { name: /Air bike/i })[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Aumenta peso' }));
    expect(ctx.activeSession!.exerciseLogs[2].sets[0].actualWeight).toBe(3000);

    // WeightTrackingView: anche i pulsanti + rispettano max 500 / 3000
    cleanup();
    renderWithProviders(<WeightTrackingView />);
    const airBikeCard = screen.getByRole('article', { name: 'Air bike (Echo / Assault Bike)' });
    fireEvent.click(within(airBikeCard).getByRole('button', { name: /Modifica/i }));
    const wtInput = screen.getByLabelText('Calorie registrate (cal)') as HTMLInputElement;
    fireEvent.focus(wtInput);
    fireEvent.change(wtInput, { target: { value: '2998' } });
    fireEvent.blur(wtInput);
    fireEvent.click(screen.getByRole('button', { name: 'Aumenta valore' }));
    expect((screen.getByLabelText('Calorie registrate (cal)') as HTMLInputElement).value).toBe('3000');
  });

  it('5. Discesa sotto min via pulsante - viene clampata al minimo consentito', () => {
    const activeSession = makeActiveSession([
      {
        variantId: 'back_squat',
        variantName: 'Back squat',
        isFondamentale: true,
        isStandalone: true,
        sets: [{ setNumber: 1, targetWeight: 1, actualWeight: 1, targetReps: 0, actualReps: 0, completed: false }]
      }
    ]);
    window.localStorage.setItem(STORAGE_KEYS.ACTIVE_SESSION, JSON.stringify(activeSession));

    let ctx!: ReturnType<typeof useWorkout>;
    const Probe = () => {
      ctx = useWorkout();
      return <ActiveWorkoutView />;
    };
    renderWithProviders(<Probe />);

    fireEvent.click(screen.getByRole('button', { name: 'Diminuisci peso' }));
    fireEvent.click(screen.getByRole('button', { name: 'Diminuisci ripetizioni' }));
    expect(ctx.activeSession!.exerciseLogs[0].sets[0].actualWeight).toBe(0);
    expect(ctx.activeSession!.exerciseLogs[0].sets[0].actualReps).toBe(0);

    cleanup();
    renderWithProviders(<WeightTrackingView />);
    const squatCard = screen.getByRole('article', { name: 'Back squat' });
    fireEvent.click(within(squatCard).getByRole('button', { name: /Modifica/i }));
    const wtWeight = screen.getByLabelText('Carico sollevato (kg)') as HTMLInputElement;
    fireEvent.focus(wtWeight);
    fireEvent.change(wtWeight, { target: { value: '1' } });
    fireEvent.blur(wtWeight);
    fireEvent.click(screen.getByRole('button', { name: 'Diminuisci valore' }));
    expect((screen.getByLabelText('Carico sollevato (kg)') as HTMLInputElement).value).toBe('0');
  });

  it('6. Coerenza completa tra input manuale e pulsanti +/- (stepNumericValue === clampNumericValue)', () => {
    const cases: ExerciseVariant[] = [
      getVariant('back_squat'),
      getVariant('panca_manubri'),
      getVariant('vogatore_metcon'),
      getVariant('air_bike'),
      getVariant('plank_isometrico')
    ];

    for (const variant of cases) {
      const c = getExerciseSetInputConstraints({
        variant,
        isFondamentale: variant.category === 'fondamentale'
      });
      const nearMax = c.primary.max - 1;
      const steppedUp = stepNumericValue(nearMax, c.primary.step, c.primary);
      const manualUp = clampNumericValue(nearMax + c.primary.step, c.primary);
      expect(steppedUp).toBe(manualUp);
      expect(steppedUp).toBe(c.primary.max);

      const steppedDown = stepNumericValue(0, -c.primary.step, c.primary);
      const manualDown = clampNumericValue(0 - c.primary.step, c.primary);
      expect(steppedDown).toBe(manualDown);
      expect(steppedDown).toBe(0);

      const secUp = stepNumericValue(c.secondary.max, 1, c.secondary);
      const secManual = clampNumericValue(c.secondary.max + 1, c.secondary);
      expect(secUp).toBe(secManual);
      expect(secUp).toBe(c.secondary.max);
    }
  });

  it('7. Metri: valori > 500 consentiti (es. 2000m, 5000m) e decimali vietati sia in ActiveWorkoutView sia in WeightTrackingView', () => {
    const activeSession = makeActiveSession([
      {
        variantId: 'vogatore_metcon',
        variantName: 'Vogatore Concept2 (RowErg)',
        isFondamentale: false,
        isStandalone: false,
        sets: [{ setNumber: 1, targetWeight: 500, actualWeight: 500, targetReps: 1, actualReps: 1, completed: false }]
      }
    ]);
    window.localStorage.setItem(STORAGE_KEYS.ACTIVE_SESSION, JSON.stringify(activeSession));

    let ctx!: ReturnType<typeof useWorkout>;
    const Probe = () => {
      ctx = useWorkout();
      return <ActiveWorkoutView />;
    };
    renderWithProviders(<Probe />);

    // In modalità Focus a coppie
    const rowInput = screen.getByLabelText('Carico Vogatore Concept2 (RowErg) in m') as HTMLInputElement;
    expect(rowInput.getAttribute('inputmode')).toBe('numeric');

    // Rifiuta decimale
    fireEvent.focus(rowInput);
    fireEvent.change(rowInput, { target: { value: '500.5' } });
    expect(rowInput.value).toBe('500');

    // Accetta 2000 m (> 500)
    fireEvent.change(rowInput, { target: { value: '2000' } });
    fireEvent.blur(rowInput);
    expect(ctx.activeSession!.exerciseLogs[0].sets[0].actualWeight).toBe(2000);

    // Pulsante + usa step 50 m -> 2050
    fireEvent.click(screen.getByRole('button', { name: 'Aumenta peso' }));
    expect(ctx.activeSession!.exerciseLogs[0].sets[0].actualWeight).toBe(2050);

    // WeightTrackingView permette 5000 m e vieta decimali
    cleanup();
    renderWithProviders(<WeightTrackingView />);
    const rowerCard = screen.getByRole('article', { name: 'Vogatore Concept2 (RowErg)' });
    fireEvent.click(within(rowerCard).getByRole('button', { name: /Modifica/i }));
    const wtRower = screen.getByLabelText('Distanza registrata (m)') as HTMLInputElement;
    expect(wtRower.getAttribute('inputmode')).toBe('numeric');
    fireEvent.focus(wtRower);
    fireEvent.change(wtRower, { target: { value: '5000.5' } });
    expect(wtRower.value).not.toBe('5000.5');
    fireEvent.change(wtRower, { target: { value: '5000' } });
    fireEvent.blur(wtRower);
    expect(wtRower.value).toBe('5000');
  });

  it('8. Calorie: valori > 500 consentiti (es. 850 cal, 1200 cal) e decimali vietati in ActiveWorkoutView e WeightTrackingView', () => {
    const activeSession = makeActiveSession([
      {
        variantId: 'air_bike',
        variantName: 'Air bike (Echo / Assault Bike)',
        isFondamentale: false,
        isStandalone: true,
        sets: [{ setNumber: 1, targetWeight: 498, actualWeight: 498, targetReps: 1, actualReps: 1, completed: false }]
      }
    ]);
    window.localStorage.setItem(STORAGE_KEYS.ACTIVE_SESSION, JSON.stringify(activeSession));

    let ctx!: ReturnType<typeof useWorkout>;
    const Probe = () => {
      ctx = useWorkout();
      return <ActiveWorkoutView />;
    };
    renderWithProviders(<Probe />);

    const bikeInput = screen.getByLabelText('Carico Air bike (Echo / Assault Bike) in cal') as HTMLInputElement;
    expect(bikeInput.getAttribute('inputmode')).toBe('numeric');

    // Step +5 supera 500 senza clamp errato (498 -> 503)
    fireEvent.click(screen.getByRole('button', { name: 'Aumenta peso' }));
    expect(ctx.activeSession!.exerciseLogs[0].sets[0].actualWeight).toBe(503);

    // Rifiuta decimale
    fireEvent.focus(bikeInput);
    fireEvent.change(bikeInput, { target: { value: '850.5' } });
    expect(bikeInput.value).toBe('503');

    // Accetta 1200 cal
    fireEvent.change(bikeInput, { target: { value: '1200' } });
    fireEvent.blur(bikeInput);
    expect(ctx.activeSession!.exerciseLogs[0].sets[0].actualWeight).toBe(1200);

    // WeightTrackingView permette > 500 cal e salva 850 cal
    cleanup();
    renderWithProviders(<WeightTrackingView />);
    const bikeCard = screen.getByRole('article', { name: 'Air bike (Echo / Assault Bike)' });
    fireEvent.click(within(bikeCard).getByRole('button', { name: /Modifica/i }));
    const wtBike = screen.getByLabelText('Calorie registrate (cal)') as HTMLInputElement;
    expect(wtBike.getAttribute('inputmode')).toBe('numeric');
    fireEvent.focus(wtBike);
    fireEvent.change(wtBike, { target: { value: '850' } });
    fireEvent.blur(wtBike);
    expect(wtBike.value).toBe('850');
    fireEvent.click(screen.getByRole('button', { name: /Salva nel Tracker/i }));
    expect(
      within(getCardCompat('Air bike (Echo / Assault Bike)')).getAllByText('850 cal').length
    ).toBeGreaterThanOrEqual(1);
  });

  it('9. Ripetizioni e Serie / Intervalli accettano solo interi', () => {
    const activeSession = makeActiveSession([
      {
        variantId: 'back_squat',
        variantName: 'Back squat',
        isFondamentale: true,
        isStandalone: true,
        sets: [{ setNumber: 1, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: false }]
      },
      {
        variantId: 'air_bike',
        variantName: 'Air bike (Echo / Assault Bike)',
        isFondamentale: false,
        isStandalone: true,
        sets: [{ setNumber: 1, targetWeight: 20, actualWeight: 20, targetReps: 1, actualReps: 1, completed: false }]
      }
    ]);
    window.localStorage.setItem(STORAGE_KEYS.ACTIVE_SESSION, JSON.stringify(activeSession));

    let ctx!: ReturnType<typeof useWorkout>;
    const Probe = () => {
      ctx = useWorkout();
      return <ActiveWorkoutView />;
    };
    renderWithProviders(<Probe />);

    const repsInput = screen.getByLabelText('Ripetizioni eseguite') as HTMLInputElement;
    expect(repsInput.getAttribute('inputmode')).toBe('numeric');
    fireEvent.focus(repsInput);
    fireEvent.change(repsInput, { target: { value: '12.5' } });
    expect(repsInput.value).toBe('5');

    fireEvent.click(screen.getAllByRole('button', { name: /Air bike/i })[0]);
    const intervalsInput = screen.getByLabelText('Serie / Intervalli') as HTMLInputElement;
    expect(intervalsInput.getAttribute('inputmode')).toBe('numeric');
    fireEvent.focus(intervalsInput);
    fireEvent.change(intervalsInput, { target: { value: '3.5' } });
    expect(intervalsInput.value).toBe('1');
    fireEvent.change(intervalsInput, { target: { value: '250' } });
    fireEvent.blur(intervalsInput);
    expect(ctx.activeSession!.exerciseLogs[1].sets[0].actualReps).toBe(200);
  });

  it('10. Secondi: durate > 200 (es. 240, 300 fino a 3600) consentite e decimali vietati in ActiveWorkoutView e WeightTrackingView', () => {
    const activeSession = makeActiveSession([
      {
        variantId: 'plank_isometrico',
        variantName: 'Plank (a terra o zavorrato)',
        isFondamentale: false,
        isStandalone: true,
        sets: [{ setNumber: 1, targetWeight: 0, actualWeight: 0, targetReps: 200, actualReps: 200, completed: false }]
      }
    ]);
    window.localStorage.setItem(STORAGE_KEYS.ACTIVE_SESSION, JSON.stringify(activeSession));

    let ctx!: ReturnType<typeof useWorkout>;
    const Probe = () => {
      ctx = useWorkout();
      return <ActiveWorkoutView />;
    };
    renderWithProviders(<Probe />);

    const durInput = screen.getByLabelText('Durata (secondi)') as HTMLInputElement;
    expect(durInput.getAttribute('inputmode')).toBe('numeric');

    // +1 oltre 200 -> 201 (non bloccato a 200)
    fireEvent.click(screen.getByRole('button', { name: 'Aumenta ripetizioni' }));
    expect(ctx.activeSession!.exerciseLogs[0].sets[0].actualReps).toBe(201);

    // Input manuale 300 s consentito
    fireEvent.focus(durInput);
    fireEvent.change(durInput, { target: { value: '300' } });
    fireEvent.blur(durInput);
    expect(ctx.activeSession!.exerciseLogs[0].sets[0].actualReps).toBe(300);

    // Decimali vietati
    fireEvent.focus(durInput);
    fireEvent.change(durInput, { target: { value: '240.5' } });
    expect(durInput.value).toBe('300');

    // Anche in vista matrice (Tutte)
    fireEvent.click(screen.getByRole('button', { name: 'Tutte' }));
    const matrixDurInput = screen.getByLabelText('Durata serie 1') as HTMLInputElement;
    fireEvent.focus(matrixDurInput);
    fireEvent.change(matrixDurInput, { target: { value: '360' } });
    fireEvent.blur(matrixDurInput);
    expect(ctx.activeSession!.exerciseLogs[0].sets[0].actualReps).toBe(360);

    // WeightTrackingView -> Durata 300s
    cleanup();
    renderWithProviders(<WeightTrackingView />);
    const plankCard = screen.getByRole('article', { name: 'Plank (a terra o zavorrato)' });
    fireEvent.click(within(plankCard).getByRole('button', { name: /Modifica/i }));
    const wtDur = screen.getByLabelText('Durata (secondi)') as HTMLInputElement;
    fireEvent.focus(wtDur);
    fireEvent.change(wtDur, { target: { value: '300' } });
    fireEvent.blur(wtDur);
    expect(wtDur.value).toBe('300');
  });

  it('11. kg e kg_lato preservano la precisione decimale (es. 11.25 kg, 22.5 kg/lato)', () => {
    const activeSession = makeActiveSession([
      {
        variantId: 'back_squat',
        variantName: 'Back squat',
        isFondamentale: true,
        isStandalone: true,
        sets: [{ setNumber: 1, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: false }]
      },
      {
        variantId: 'panca_manubri',
        variantName: 'Panca piana con manubri',
        isFondamentale: false,
        isStandalone: true,
        sets: [{ setNumber: 1, targetWeight: 20, actualWeight: 20, targetReps: 10, actualReps: 10, completed: false }]
      }
    ]);
    window.localStorage.setItem(STORAGE_KEYS.ACTIVE_SESSION, JSON.stringify(activeSession));

    let ctx!: ReturnType<typeof useWorkout>;
    const Probe = () => {
      ctx = useWorkout();
      return <ActiveWorkoutView />;
    };
    renderWithProviders(<Probe />);

    const squatInput = screen.getByLabelText('Carico Back squat in kg') as HTMLInputElement;
    expect(squatInput.getAttribute('inputmode')).toBe('decimal');
    fireEvent.focus(squatInput);
    fireEvent.change(squatInput, { target: { value: '11.25' } });
    fireEvent.blur(squatInput);
    expect(ctx.activeSession!.exerciseLogs[0].sets[0].actualWeight).toBe(11.25);

    fireEvent.click(screen.getAllByRole('button', { name: /Panca piana con manubri/i })[0]);
    const dbInput = screen.getByLabelText('Carico Panca piana con manubri in kg/lato') as HTMLInputElement;
    expect(dbInput.getAttribute('inputmode')).toBe('decimal');
    fireEvent.focus(dbInput);
    fireEvent.change(dbInput, { target: { value: '22.5' } });
    fireEvent.blur(dbInput);
    expect(ctx.activeSession!.exerciseLogs[1].sets[0].actualWeight).toBe(22.5);
  });

  it('12. Regressione: valori 0 espliciti preservati (zavorra corpo libero e ActiveWorkoutView)', () => {
    const activeSession = makeActiveSession([
      {
        variantId: 'trazioni_sbarra',
        variantName: 'Trazioni alla sbarra (Pull-up)',
        isFondamentale: true,
        isStandalone: true,
        sets: [{ setNumber: 1, targetWeight: 0, actualWeight: 0, targetReps: 8, actualReps: 8, completed: false }]
      }
    ]);
    window.localStorage.setItem(STORAGE_KEYS.ACTIVE_SESSION, JSON.stringify(activeSession));

    let ctx!: ReturnType<typeof useWorkout>;
    const Probe = () => {
      ctx = useWorkout();
      return <ActiveWorkoutView />;
    };
    renderWithProviders(<Probe />);

    const pullupWeight = screen.getByLabelText(/Carico Trazioni alla sbarra/i) as HTMLInputElement;
    expect(pullupWeight.value).toBe('0');
    fireEvent.click(screen.getByRole('button', { name: 'Diminuisci peso' }));
    expect(ctx.activeSession!.exerciseLogs[0].sets[0].actualWeight).toBe(0);
    expect(pullupWeight.value).toBe('0');
  });

  it('13. Regressione: default introdotti in C.8.1-B (metri=1, calorie=1, secondi=45, ripetizioni=1) restano invariati', () => {
    renderWithProviders(<WeightTrackingView />);

    const rowCard = screen.getByRole('article', { name: 'Vogatore Concept2 (RowErg)' });
    fireEvent.click(within(rowCard).getByRole('button', { name: /Modifica/i }));
    expect((screen.getByLabelText('Distanza registrata (m)') as HTMLInputElement).value).toBe('1');
    expect((screen.getByLabelText('Serie / Intervalli') as HTMLInputElement).value).toBe('1');
    fireEvent.click(screen.getByRole('button', { name: 'Annulla' }));

    const bikeCard = screen.getByRole('article', { name: 'Air bike (Echo / Assault Bike)' });
    fireEvent.click(within(bikeCard).getByRole('button', { name: /Modifica/i }));
    expect((screen.getByLabelText('Calorie registrate (cal)') as HTMLInputElement).value).toBe('1');
    expect((screen.getByLabelText('Serie / Intervalli') as HTMLInputElement).value).toBe('1');
    fireEvent.click(screen.getByRole('button', { name: 'Annulla' }));

    const plankCard = screen.getByRole('article', { name: 'Plank (a terra o zavorrato)' });
    fireEvent.click(within(plankCard).getByRole('button', { name: /Modifica/i }));
    expect((screen.getByLabelText('Durata (secondi)') as HTMLInputElement).value).toBe('45');
  });

  it('14. Regressione: preset espliciti come 3 × 10 e WOD restano pienamente compatibili', () => {
    const onSelect = vi.fn();
    renderWithProviders(
      <VariantSelectorModal
        currentVariantId=""
        pattern=""
        isOpen={true}
        mode="add_standalone"
        onClose={vi.fn()}
        onSelect={onSelect}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: '3 × 10' }));
    fireEvent.change(screen.getByPlaceholderText(/Cerca nome, muscolo/i), {
      target: { value: 'Back squat' }
    });
    const squatButtons = screen.getAllByRole('button', { name: /Back squat/i });
    fireEvent.click(squatButtons[squatButtons.length - 1]);
    expect(onSelect).toHaveBeenLastCalledWith('back_squat', false, { sets: 3, reps: 10 });
  });

  it('15. Coerenza cross-componente tra VariantSelectorModal, RoutineEditorModal e MetconCustomizerModal', () => {
    // 15a. VariantSelectorModal: step incremento rispetta precisione e limite della metrica
    const onSelect = vi.fn();
    renderWithProviders(
      <VariantSelectorModal
        currentVariantId=""
        pattern=""
        isOpen={true}
        mode="swap"
        onClose={vi.fn()}
        onSelect={onSelect}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /^Nuovo$/i }));
    const selects = screen.getAllByRole('combobox');
    // Select Unità di misura: option 'metri'
    const unitSelect = selects.find(s => within(s).queryByText('Distanza (metri)'))!;
    fireEvent.change(unitSelect, { target: { value: 'metri' } });

    const stepInput = screen.getByLabelText('Step incremento') as HTMLInputElement;
    expect(stepInput.getAttribute('inputmode')).toBe('numeric');
    fireEvent.focus(stepInput);
    fireEvent.change(stepInput, { target: { value: '12.5' } });
    expect(stepInput.value).toBe('50');
    fireEvent.change(stepInput, { target: { value: '1000' } });
    fireEvent.blur(stepInput);
    expect(stepInput.value).toBe('1000');

    // Clamp > 5000 su metri step
    fireEvent.focus(stepInput);
    fireEvent.change(stepInput, { target: { value: '9000' } });
    fireEvent.blur(stepInput);
    expect(stepInput.value).toBe('5000');
    expect(getVariantStepInputConstraints('metri', false)).toMatchObject({
      min: 1,
      max: METRIC_LIMITS.STEP_METERS_MAX,
      allowDecimal: false
    });
    expect(getInitialTargetInputConstraints('metri')).toMatchObject({
      min: 0,
      max: METRIC_LIMITS.DISTANCE_METERS_MAX,
      allowDecimal: false
    });

    // 15b. RoutineEditorModal: usa ExerciseFormModal senza initialWeightKg e applica limiti positivi coerenti allo step
    cleanup();
    renderWithProviders(
      <RoutineEditorModal routine={makeRoutine()} isOpen={true} onClose={vi.fn()} />
    );
    fireEvent.click(screen.getByRole('button', { name: /Crea Esercizio/i }));
    expect(screen.queryByLabelText(/Carico iniziale|Target iniziale|Zavorra iniziale/i)).not.toBeInTheDocument();

    const unitEditSelect = screen.getByLabelText('Unità di misura');
    fireEvent.change(unitEditSelect, { target: { value: 'metri' } });
    const editStepMetersInput = screen.getByLabelText('Step incremento') as HTMLInputElement;
    expect(editStepMetersInput.getAttribute('inputmode')).toBe('numeric');
    fireEvent.focus(editStepMetersInput);
    fireEvent.change(editStepMetersInput, { target: { value: '2500' } });
    fireEvent.blur(editStepMetersInput);
    expect(editStepMetersInput.value).toBe('2500');

    // Passando a kg, lo step viene riportato ai vincoli kg (decimal, step positivo <= 500)
    fireEvent.change(unitEditSelect, { target: { value: 'kg' } });
    const editStepKgInput = screen.getByLabelText('Step incremento') as HTMLInputElement;
    expect(editStepKgInput.getAttribute('inputmode')).toBe('decimal');
    fireEvent.focus(editStepKgInput);
    fireEvent.change(editStepKgInput, { target: { value: '0' } });
    fireEvent.blur(editStepKgInput);
    expect(Number(editStepKgInput.value)).toBeGreaterThanOrEqual(METRIC_LIMITS.STEP_WEIGHT_MIN);

    // 15c. MetconCustomizerModal: azzerare distanceMeters e ridigitare mantiene distanceMeters (non calorie)
    cleanup();
    const onApply = vi.fn();
    const initialMetcon: MetconResultLog = {
      title: 'Test Distance Preserve',
      type: 'for_time',
      timeCapSec: 1200,
      targetRounds: 3,
      roundsCompleted: 0,
      partialReps: 0,
      elapsedTimeSec: 0,
      sensations: '',
      finishedBeforeCap: false,
      movements: [{ name: 'Run', repsOrDist: '400m', distanceMeters: 400 }]
    };
    renderWithProviders(
      <MetconWorkspaceModal
        isOpen={true}
        onClose={vi.fn()}
        contextMode="standalone"
        existingMetcon={initialMetcon}
        onStartStandaloneSession={onApply}
      />
    );
    fireEvent.click(screen.getByRole('tab', { name: /Crea \/ Modifica/i }));

    const inlineDistInput = screen.getByLabelText('Distanza movimento 1 in metri') as HTMLInputElement;
    fireEvent.focus(inlineDistInput);
    fireEvent.change(inlineDistInput, { target: { value: '' } });
    fireEvent.blur(inlineDistInput);
    fireEvent.focus(inlineDistInput);
    fireEvent.change(inlineDistInput, { target: { value: '1000' } });
    fireEvent.blur(inlineDistInput);

    const movementUnitSelect = screen.getByLabelText('Unità movimento 1');
    fireEvent.change(movementUnitSelect, { target: { value: 'calorie' } });
    const calInput = screen.getByLabelText('Calorie movimento 1') as HTMLInputElement;
    fireEvent.focus(calInput);
    fireEvent.change(calInput, { target: { value: '1500' } });
    fireEvent.blur(calInput);
    expect(calInput.value).toBe('1500');

    // Cambia unità a metri per testare input metri
    fireEvent.change(movementUnitSelect, { target: { value: 'metri' } });
    const distInput = screen.getByLabelText('Distanza movimento 1 in metri') as HTMLInputElement;
    fireEvent.focus(distInput);
    fireEvent.change(distInput, { target: { value: '25000' } });
    fireEvent.blur(distInput);
    expect(distInput.value).toBe('25000');

    fireEvent.click(screen.getByRole('button', { name: /Avvia sessione/i }));
    expect(onApply).toHaveBeenCalledTimes(1);
    const applied: MetconResultLog = onApply.mock.calls[0][0];
    expect(applied.movements[0].distanceMeters).toBe(25000);
    expect(applied.movements[0].caloriesKcal).toBeUndefined();
  });

  it('16. Regressione: regole METCON ed etichette "Serie / Intervalli" restano intatte', () => {
    const activeSession = makeActiveSession([
      {
        variantId: 'air_bike',
        variantName: 'Air bike (Echo / Assault Bike)',
        isFondamentale: false,
        isStandalone: true,
        sets: [{ setNumber: 1, targetWeight: 20, actualWeight: 20, targetReps: 1, actualReps: 1, completed: false }]
      },
      {
        variantId: 'plank_isometrico',
        variantName: 'Plank (a terra o zavorrato)',
        isFondamentale: false,
        isStandalone: true,
        sets: [{ setNumber: 1, targetWeight: 0, actualWeight: 0, targetReps: 45, actualReps: 45, completed: false }]
      }
    ]);
    window.localStorage.setItem(STORAGE_KEYS.ACTIVE_SESSION, JSON.stringify(activeSession));
    renderWithProviders(<ActiveWorkoutView />);

    expect(screen.getByText('Calorie (cal)')).toBeInTheDocument();
    expect(screen.getByText('Serie / Intervalli')).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole('button', { name: /Plank/i })[0]);
    expect(screen.getByText('Durata (sec)')).toBeInTheDocument();
  });
});

function getCardCompat(variantName: string): HTMLElement {
  return screen.getByRole('article', { name: variantName });
}
