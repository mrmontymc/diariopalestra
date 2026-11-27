import { describe, expect, it } from 'vitest';
import {
  estimateBodyweightAware1RM,
  getBodyweightBiomechanics,
  getBodyweightRatio,
  getEffectiveSetVolumeKg,
  getStatureWorkFactor,
  isBodyweightExerciseName,
  isBodyweightLog,
  isBodyweightVariant,
} from '../utils/bodyweight';
import type { CardioUserProfile, ExerciseVariant } from '../types/workout';

const athlete75: CardioUserProfile = {
  gender: 'uomo',
  weightKg: 75,
  heightCm: 175,
  age: 30,
};

const athleteTall90: CardioUserProfile = {
  gender: 'uomo',
  weightKg: 90,
  heightCm: 196,
  age: 28,
};

describe('bodyweight — identificazione esercizi e varianti', () => {
  it('distingue esercizi a corpo libero da macchine e pesi liberi', () => {
    expect(isBodyweightExerciseName('Trazioni alla sbarra')).toBe(true);
    expect(isBodyweightExerciseName('Air Squat')).toBe(true);
    expect(isBodyweightExerciseName('Dip alle panche')).toBe(true);
    expect(isBodyweightExerciseName('Burpees over bar')).toBe(true);
    expect(isBodyweightExerciseName('Toes to bar')).toBe(true);

    expect(isBodyweightExerciseName('Lat Machine')).toBe(false);
    expect(isBodyweightExerciseName('Squat Bilanciere')).toBe(false);
    expect(isBodyweightExerciseName('Leg Extension')).toBe(false);
    expect(isBodyweightExerciseName('Panca Piana Manubri')).toBe(false);
    expect(isBodyweightExerciseName('')).toBe(false);
  });

  it('rispetta esclusioni esplicite e attrezzatura in isBodyweightVariant e isBodyweightLog', () => {
    expect(isBodyweightVariant(null)).toBe(false);
    expect(isBodyweightVariant(undefined)).toBe(false);
    expect(
      isBodyweightVariant({ id: 'leg_extension', name: 'Leg Extension', equipment: 'corpo libero' })
    ).toBe(false);
    expect(
      isBodyweightVariant({ id: 'leg_curl', name: 'Leg Curl' })
    ).toBe(false);
    expect(
      isBodyweightVariant({ id: 'custom_bw', name: 'Esercizio Custom', equipment: 'corpo libero' })
    ).toBe(true);
    expect(
      isBodyweightVariant({ id: 'custom_bar', name: 'Skill Sbarra', equipment: 'sbarra' })
    ).toBe(true);

    expect(
      isBodyweightLog(
        { variantId: 'pullup', variantName: 'Trazioni' },
        { id: 'lat_machine_x', name: 'Lat Machine', equipment: 'cavi' }
      )
    ).toBe(false);
    expect(isBodyweightLog({ variantId: 'pushup', variantName: 'Piegamenti sulle braccia' })).toBe(true);
  });
});

describe('bodyweight — rapporti biomeccanici e fattore statura', () => {
  it('applica i rapporti di carico corporeo per categoria di movimento', () => {
    expect(getBodyweightRatio('Trazioni alla sbarra')).toBe(0.95);
    expect(getBodyweightRatio('Corsa 400m')).toBe(1.0);
    expect(getBodyweightRatio('Burpee')).toBe(0.88);
    expect(getBodyweightRatio('Air Squat')).toBe(0.78);
    expect(getBodyweightRatio('Push-up piedi rialzati')).toBe(0.75);
    expect(getBodyweightRatio('Dip alle panche')).toBe(0.72);
    expect(getBodyweightRatio('Piegamenti')).toBe(0.65);
    expect(getBodyweightRatio('Australian Row')).toBe(0.62);
    expect(getBodyweightRatio('Sit-up')).toBe(0.55);
    expect(getBodyweightRatio('Plank')).toBe(0.52);
    expect(getBodyweightRatio('Esercizio generico')).toBe(0.7);
  });

  it('calcola e limita getStatureWorkFactor tra 0.88 e 1.16 con fallback sicuro', () => {
    expect(getStatureWorkFactor(athlete75)).toBe(1);
    expect(getStatureWorkFactor(athleteTall90)).toBe(1.12);
    expect(getStatureWorkFactor({ ...athlete75, heightCm: 230 })).toBe(1.16);
    expect(getStatureWorkFactor({ ...athlete75, heightCm: 130 })).toBe(0.88);
    expect(getStatureWorkFactor({ ...athlete75, heightCm: 80 })).toBe(1);
  });
});

describe('bodyweight — biomeccanica, volume effettivo e 1RM', () => {
  it('calcola getBodyweightBiomechanics senza mutare gli input', () => {
    const frozenVariant: Partial<ExerciseVariant> = Object.freeze({
      id: 'trazioni_sbarra',
      name: 'Trazioni alla sbarra',
      equipment: 'sbarra',
      defaultUnit: 'ripetizioni',
    });
    const frozenProfile = Object.freeze({ ...athlete75 });

    const bio = getBodyweightBiomechanics(frozenVariant, 10, frozenProfile);
    expect(bio.isBodyweight).toBe(true);
    expect(bio.isIsometric).toBe(false);
    expect(bio.ratio).toBe(0.95);
    expect(bio.bodyMassMovedKg).toBe(71.3);
    expect(bio.extraWeightKg).toBe(10);
    expect(bio.effectiveLoadKg).toBe(81.3);
    expect(bio.statureWorkFactor).toBe(1);
    expect(bio.mechanicalLoadPerRepKg).toBe(81.3);
  });

  it('gestisce zavorre negative, peso atleta invalido e varianti non bodyweight', () => {
    const invalidWeightProfile: CardioUserProfile = { ...athlete75, weightKg: 20 };
    const bioBw = getBodyweightBiomechanics('Push-up', -5, invalidWeightProfile);
    // weightKg <= 30 ricade sul default 75 kg -> 75 * 0.65 = 48.8
    expect(bioBw.bodyMassMovedKg).toBe(48.8);
    expect(bioBw.extraWeightKg).toBe(0);

    const bioExt = getBodyweightBiomechanics('Squat Bilanciere', 100, athleteTall90);
    expect(bioExt.isBodyweight).toBe(false);
    expect(bioExt.statureWorkFactor).toBe(1);
    expect(bioExt.effectiveLoadKg).toBe(100);

    const bioNull = getBodyweightBiomechanics(null, 20, athlete75);
    expect(bioNull.isBodyweight).toBe(false);
    expect(bioNull.effectiveLoadKg).toBe(20);
  });

  it('calcola getEffectiveSetVolumeKg per esterni, corpo libero dinamici e isometrici', () => {
    expect(getEffectiveSetVolumeKg('Squat Bilanciere', 100, 0, athlete75)).toBe(0);
    expect(getEffectiveSetVolumeKg('Squat Bilanciere', 102.5, 5, athlete75)).toBe(512.5);
    // Push-up: 75 * 0.65 = 48.8 kg * 10 rip = 488 kg
    expect(getEffectiveSetVolumeKg('Push-up', 0, 10, athlete75)).toBe(488);
    // Plank (isometrico): 60s -> 60/15 = 4 cicli equivalenti * (75 * 0.52 = 39 kg) = 156 kg
    expect(getEffectiveSetVolumeKg('Plank', 0, 60, athlete75)).toBe(156);
    // Plank breve (<15s) mantiene minimo 1 ciclo equivalente
    expect(getEffectiveSetVolumeKg('Plank', 0, 10, athlete75)).toBe(39);
  });

  it('calcola estimateBodyweightAware1RM per esercizi a corpo libero e con bilanciere', () => {
    expect(estimateBodyweightAware1RM('Trazioni', 0, 0, athlete75)).toBe(0);
    expect(estimateBodyweightAware1RM('Trazioni', 10, 1, athlete75)).toBe(81.3);
    // 81.3 * (1 + 10/30) = 108.4
    expect(estimateBodyweightAware1RM('Trazioni', 10, 10, athlete75)).toBe(108.4);
    expect(estimateBodyweightAware1RM('Squat Bilanciere', 100, 5, athlete75)).toBe(116.7);
  });
});
