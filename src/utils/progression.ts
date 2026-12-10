import { ExerciseVariant, SetEntry } from '../types/workout';
import { classifyExerciseSemantics } from './exerciseSemantics';

/**
 * Estimates 1-Rep Max using the Epley formula
 */
export function estimate1RM(weightKg: number, reps: number): number {
  if (!Number.isFinite(weightKg) || !Number.isFinite(reps) || reps <= 0 || weightKg <= 0) return 0;
  if (reps === 1) return weightKg;
  return Math.round((weightKg * (1 + reps / 30)) * 10) / 10;
}

export interface ProgressionFeedback {
  type: 'increase' | 'maintain' | 'fatigue_warning' | 'custom';
  message: string;
  suggestedWeightChangeKg?: number;
  newSuggestedWeightKg?: number;
  badgeText: string;
}

function toNonNegativeFiniteOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}

function hasCompletedSetHitTargetReps(set: SetEntry, requiredReps: unknown): boolean {
  if (set.completed !== true) return false;
  const actualReps = toNonNegativeFiniteOrNull(set.actualReps);
  const actualWeight = toNonNegativeFiniteOrNull(set.actualWeight);
  const targetReps = toNonNegativeFiniteOrNull(requiredReps);
  if (actualReps === null || actualWeight === null || targetReps === null) {
    return false;
  }
  return actualReps >= targetReps;
}

/**
 * Evaluates completed sets for an exercise against its target and PDF rules
 */
export function evaluateProgression(
  variant: ExerciseVariant,
  completedSets: SetEntry[],
  currentWeightKg: number,
  consecutiveDropCount = 0
): ProgressionFeedback | null {
  if (!completedSets || completedSets.length === 0) return null;

  const validSets = completedSets.filter(s => s.completed === true);
  if (validSets.length === 0) return null;

  const semantics = classifyExerciseSemantics(variant);
  if (!semantics.isProgressionEligible && !semantics.isDynamicBodyweightStrength) {
    return null;
  }

  const unitText = semantics.displayExternalUnit;
  const safeCurrentWeightKg = toNonNegativeFiniteOrNull(currentWeightKg);

  // Check if consecutive fatigue drop occurred
  if (consecutiveDropCount >= 2 && variant.category === 'fondamentale') {
    return {
      type: 'fatigue_warning',
      badgeText: '⚠️ Allerta Affaticamento',
      message: 'Hai registrato un calo di ≥2 ripetizioni per 2 sedute di fila. Come da scheda: salta la seduta braccia e il metcon per recuperare.',
      suggestedWeightChangeKg: 0
    };
  }

  // Esercizi dinamici a corpo libero: separati dalle regole di incremento carico esterno
  if (semantics.isDynamicBodyweightStrength) {
    const pullText = `${variant.id} ${variant.name}`.toLowerCase();
    const isVerticalPullUp =
      variant.id === 'trazioni_sbarra' ||
      variant.id === 'trazioni_chinup' ||
      (variant.parentPattern === 'pullup' &&
        !/australian|rematore inverso|inverted row|ring row/.test(pullText));
    if (isVerticalPullUp) {
      const baseBallast = safeCurrentWeightKg ?? 0;
      const all8Reps =
        validSets.length >= 4 && validSets.every(s => hasCompletedSetHitTargetReps(s, 8));
      if (all8Reps) {
        const step = baseBallast > 0 ? variant.suggestedStepKg || 2.5 : 2.5;
        return {
          type: 'increase',
          badgeText:
            baseBallast > 0
              ? `🎯 Incremento Zavorra (+${step} kg)`
              : '🎯 Zavorra Consigliata (+2,5 kg)',
          message:
            baseBallast > 0
              ? `Hai chiuso un 4×8 con ${baseBallast} kg di zavorra! Prossima seduta: ${baseBallast + step} kg.`
              : 'Hai chiuso un 4×8 solido a corpo libero! È ora di appendere un peso (+2,5 kg con cintura/disco).',
          suggestedWeightChangeKg: step,
          newSuggestedWeightKg: baseBallast + step
        };
      }
      return {
        type: 'maintain',
        badgeText: 'Consolidamento Corpo Libero',
        message:
          'Consolida tutte le 4×8 ripetizioni pulite a corpo libero prima di aggiungere zavorra.',
        suggestedWeightChangeKg: 0,
        newSuggestedWeightKg: baseBallast
      };
    }

    // Altri esercizi BW dinamici (dip tra panche, push-up, australian row, air squat):
    // niente progressione automatica in kg basata su categorie pesistiche
    return null;
  }

  // Fondamentali progression: chiudi tutti i 4x5 puliti -> aggiungi step
  if (variant.category === 'fondamentale') {
    const isHipThrust = variant.parentPattern === 'thrust';
    const allTargetCompleted =
      safeCurrentWeightKg !== null &&
      validSets.length >= 4 &&
      validSets.every(s => hasCompletedSetHitTargetReps(s, s.targetReps || 5));
    if (allTargetCompleted) {
      const step = variant.suggestedStepKg || (isHipThrust ? 5.0 : unitText === 'kg/lato' ? 2.0 : 2.5);
      return {
        type: 'increase',
        badgeText: `🔥 Progressione +${step} ${unitText}`,
        message: variant.progressionRule
          ? `${variant.progressionRule} (Prossima seduta: carica ${safeCurrentWeightKg + step} ${unitText})`
          : `Hai chiuso tutti i 4×5 puliti con margine! Prossima seduta: carica ${safeCurrentWeightKg + step} ${unitText} (+${step} ${unitText}).`,
        suggestedWeightChangeKg: step,
        newSuggestedWeightKg: safeCurrentWeightKg + step
      };
    }
  }

  // Metabolici progression: chiudi 4x12 -> passa al manubrio/kb successivo
  if (variant.category === 'metabolico') {
    const all12Hit =
      safeCurrentWeightKg !== null &&
      validSets.length >= 4 &&
      validSets.every(s => hasCompletedSetHitTargetReps(s, 12));
    if (all12Hit) {
      const step = variant.suggestedStepKg || (variant.equipment === 'kettlebell' ? 4 : 2);
      return {
        type: 'increase',
        badgeText: '💪 Livello Superato',
        message: variant.progressionRule
          ? `${variant.progressionRule} (+${step} ${unitText})`
          : `Hai chiuso 4×12 completi! Ottimo stimolo metabolico: passa al carico successivo (+${step} ${unitText}).`,
        suggestedWeightChangeKg: step,
        newSuggestedWeightKg: safeCurrentWeightKg + step
      };
    }
  }

  // Braccia progression
  if (variant.category === 'braccia' || variant.category === 'accessorio') {
    const allHit =
      safeCurrentWeightKg !== null &&
      validSets.length >= 3 &&
      validSets.every(s => hasCompletedSetHitTargetReps(s, s.targetReps));
    if (allHit) {
      const step = variant.suggestedStepKg || (unitText === 'kg/lato' ? 2.0 : 1.25);
      return {
        type: 'increase',
        badgeText: `✨ Obiettivo Raggiunto (+${step} ${unitText})`,
        message: variant.progressionRule
          ? `${variant.progressionRule} (+${step} ${unitText})`
          : `Serie completate con margine. Puoi aumentare di ${step} ${unitText} al prossimo allenamento.`,
        suggestedWeightChangeKg: step,
        newSuggestedWeightKg: safeCurrentWeightKg + step
      };
    }
  }

  // Custom or functional ponderable exercise progression
  if (semantics.isProgressionEligible && variant.progressionRule && (variant.suggestedStepKg || 0) > 0) {
    const allHit =
      safeCurrentWeightKg !== null &&
      validSets.length >= 3 &&
      validSets.every(s => hasCompletedSetHitTargetReps(s, s.targetReps || 5));
    if (allHit) {
      const step = variant.suggestedStepKg || 2.5;
      return {
        type: 'increase',
        badgeText: `🔥 Progressione +${step} ${unitText}`,
        message: `${variant.progressionRule} (Prossimo target: ${safeCurrentWeightKg + step} ${unitText})`,
        suggestedWeightChangeKg: step,
        newSuggestedWeightKg: safeCurrentWeightKg + step
      };
    }
  }

  return {
    type: 'maintain',
    badgeText: 'Mantenimento Carico',
    message: variant.progressionRule
      ? `Regola: ${variant.progressionRule}`
      : 'Continua a consolidare la tecnica e la velocità delle ripetizioni con questo carico prima di salire.',
    suggestedWeightChangeKg: 0,
    ...(safeCurrentWeightKg !== null ? { newSuggestedWeightKg: safeCurrentWeightKg } : {})
  };
}
