import { describe, expect, it } from 'vitest';
import {
  PROGRESSION_PROGRAMS,
  calculatePrescribedWeight,
  computeWorkingReferenceMax,
  estimate1RM,
  expandDayPrescriptionToSets,
  formatBlocksCompact,
  formatBlocksWithKg,
  getDayPrescription,
  getEffectiveRoundingStep,
  getProgressionProgramById,
  getWeekPrescription,
  roundToGymIncrement,
} from '../data/progressionPrograms';
import type { ProgressionApproachId, ProgressionLiftGoal } from '../types/workout';

const sampleLift: ProgressionLiftGoal = {
  variantId: 'squat_bilanciere',
  variantName: 'Squat Bilanciere',
  current1RM: 100,
  target1RM: 122,
  stepKg: 2.5,
  roundingMode: 'auto',
};

describe('progressionPrograms — cataloghi e lookup', () => {
  it('espone i 3 programmi attesi con durate coerenti', () => {
    expect(PROGRESSION_PROGRAMS).toHaveLength(3);
    const byId = Object.fromEntries(PROGRESSION_PROGRAMS.map(p => [p.id, p]));
    expect(byId.tidow_distribuito.totalWeeks).toBe(12);
    expect(byId.tidow_distribuito.weeks).toHaveLength(12);
    expect(byId.dup_ondulata.totalWeeks).toBe(6);
    expect(byId.dup_ondulata.weeks).toHaveLength(6);
    expect(byId.lineare_forza.totalWeeks).toBe(8);
    expect(byId.lineare_forza.weeks).toHaveLength(8);
  });

  it('restituisce il programma corretto e fa fallback su tidow_distribuito per ID sconosciuto', () => {
    expect(getProgressionProgramById('dup_ondulata').id).toBe('dup_ondulata');
    expect(getProgressionProgramById('lineare_forza').id).toBe('lineare_forza');
    expect(getProgressionProgramById('non_esistente' as ProgressionApproachId).id).toBe('tidow_distribuito');
  });

  it('esegue clamp su settimana e giorno fuori intervallo in getWeekPrescription e getDayPrescription', () => {
    const program = getProgressionProgramById('dup_ondulata');
    expect(getWeekPrescription(program, 0).weekNumber).toBe(1);
    expect(getWeekPrescription(program, 99).weekNumber).toBe(6);

    const week1 = getWeekPrescription(program, 1);
    expect(getDayPrescription(week1, 0).dayNumber).toBe(1);
    expect(getDayPrescription(week1, 10).dayNumber).toBe(week1.days.length);
  });
});

describe('progressionPrograms — stima 1RM e arrotondamenti', () => {
  it('calcola estimate1RM con Epley arrotondato ai 0.5 kg e cap a 15 ripetizioni', () => {
    expect(estimate1RM(0, 5)).toBe(0);
    expect(estimate1RM(-80, 5)).toBe(0);
    expect(estimate1RM(100, 1)).toBe(100);
    expect(estimate1RM(100, 0)).toBe(0);
    expect(estimate1RM(100, -1)).toBe(0);
    expect(estimate1RM(Number.NaN, 5)).toBe(0);
    expect(estimate1RM(100, Number.NaN)).toBe(0);
    expect(estimate1RM(100, 10)).toBe(133.5);
    expect(estimate1RM(100, 15)).toBe(150);
    // Oltre 15 ripetizioni applica cap a 15
    expect(estimate1RM(100, 20)).toBe(150);
  });

  it('arrotonda al passo pratico da palestra con roundToGymIncrement senza errori negativi', () => {
    expect(roundToGymIncrement(101.24, 2.5)).toBe(100);
    expect(roundToGymIncrement(101.26, 2.5)).toBe(102.5);
    expect(roundToGymIncrement(63.4, 1)).toBe(63);
    expect(roundToGymIncrement(63.4, 0)).toBe(62.5);
    expect(roundToGymIncrement(-10, 2.5)).toBe(0);
  });

  it('seleziona il passo effettivo in modalità auto vs manual', () => {
    expect(getEffectiveRoundingStep(15, 2.5, 'auto')).toBe(0.25);
    expect(getEffectiveRoundingStep(35, 2.5, 'auto')).toBe(0.5);
    expect(getEffectiveRoundingStep(100, 2.5, 'auto')).toBe(1);
    expect(getEffectiveRoundingStep(140, 2.5, 'auto')).toBe(2.5);
    expect(getEffectiveRoundingStep(0, 2.5, 'auto')).toBe(0.5);
    expect(getEffectiveRoundingStep(100, 5, 'manual')).toBe(5);
    expect(getEffectiveRoundingStep(100, -1, 'manual')).toBe(2.5);
  });
});

describe('progressionPrograms — progressione settimanale e prescrizione carichi', () => {
  it('interpola linearmente il massimale di riferimento tra settimana 1 e settimana finale', () => {
    expect(computeWorkingReferenceMax(sampleLift, 1, 12)).toBe(100);
    expect(computeWorkingReferenceMax(sampleLift, 12, 12)).toBe(122);
    // Settimana 6 su 12: 100 + 22 * (5 / 11) = 110
    expect(computeWorkingReferenceMax(sampleLift, 6, 12)).toBe(110);
    // Clamp oltre totalWeeks
    expect(computeWorkingReferenceMax(sampleLift, 20, 12)).toBe(122);
  });

  it('deriva una base al 90% del target se current1RM è 0 ma target1RM è impostato', () => {
    const targetOnly: ProgressionLiftGoal = {
      variantId: 'panca',
      variantName: 'Panca Piana',
      current1RM: 0,
      target1RM: 100,
      stepKg: 2.5,
    };
    expect(computeWorkingReferenceMax(targetOnly, 1, 6)).toBe(90);
    expect(computeWorkingReferenceMax(targetOnly, 6, 6)).toBe(100);
  });

  it('gestisce current1RM=0 e target1RM=0, ciclo di 1 settimana e target < current', () => {
    const zeroLift: ProgressionLiftGoal = {
      variantId: 'x',
      variantName: 'X',
      current1RM: 0,
      target1RM: 0,
      stepKg: 2.5,
    };
    expect(computeWorkingReferenceMax(zeroLift, 1, 8)).toBe(0);
    expect(calculatePrescribedWeight(zeroLift, 80, 1, 8)).toBe(0);

    expect(computeWorkingReferenceMax(sampleLift, 1, 1)).toBe(100);

    const lowerTarget: ProgressionLiftGoal = {
      ...sampleLift,
      current1RM: 100,
      target1RM: 80,
    };
    expect(computeWorkingReferenceMax(lowerTarget, 6, 6)).toBe(100);
  });

  it('aumenta il carico prescritto a parità di percentuale con l’avanzare delle settimane e supporta durate personalizzate', () => {
    const w1 = calculatePrescribedWeight(sampleLift, 75, 1, 12);
    const w6 = calculatePrescribedWeight(sampleLift, 75, 6, 12);
    const w12 = calculatePrescribedWeight(sampleLift, 75, 12, 12);
    expect(w1).toBe(75);
    expect(w6).toBe(83);
    expect(w12).toBe(92);

    // Con durata ciclo impostata a 5 settimane invece di 12, il 100% della settimana 5 centra esattamente target1RM
    const exactTarget = calculatePrescribedWeight(
      { ...sampleLift, target1RM: 122.3 },
      100,
      5,
      5
    );
    expect(exactTarget).toBe(122.3);
  });

  it('espande i blocchi in SetEntry[] sequenziali e formatta i riepiloghi', () => {
    const tidow = getProgressionProgramById('tidow_distribuito');
    const week4 = getWeekPrescription(tidow, 4);
    const day1 = getDayPrescription(week4, 1);

    const sets = expandDayPrescriptionToSets(day1, sampleLift, 4, 12);
    // Tidow Week 4 Day 1: 1 + 1 + 3 + 1 + 1 = 7 serie
    expect(sets).toHaveLength(7);
    expect(sets.map(s => s.setNumber)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(sets.every(s => s.completed === false)).toBe(true);
    expect(sets.every(s => s.actualWeight === s.targetWeight && s.actualReps === s.targetReps)).toBe(true);
    expect(sets[2].targetPercent).toBe(87);
    expect(sets[2].setLabel).toBe('Apice neurale');

    const compact = formatBlocksCompact(day1.blocks);
    expect(compact).toContain('80% ×4');
    expect(compact).toContain('87% 2×3');

    const withKg = formatBlocksWithKg(day1.blocks, sampleLift, 4, 12);
    expect(withKg).toContain('kg');
    expect(withKg.split(' · ')).toHaveLength(day1.blocks.length);
  });
});
