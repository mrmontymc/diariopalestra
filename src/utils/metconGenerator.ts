import { MetconMovementItem, MetconResultLog, MetconConfig, ExerciseVariant } from '../types/workout';
import {
  adaptMetconCandidates,
  formatPrescriptionLabel,
  scalePrescriptionForDuration,
  MetconCandidate
} from './metconCandidateAdapter';

export interface GeneratedMetcon {
  id: string;
  title: string;
  type: 'amrap' | 'for_time' | 'emom';
  durationMin: number;
  timeCapSec: number;
  targetRounds?: number;
  emomIntervalSec?: number;
  cardioMovement: MetconMovementItem;
  functionalMovements: MetconMovementItem[];
  allMovements: MetconMovementItem[];
  instructions: string;
}

export interface GeneratorOptions {
  durationMin?: number; // 9 to 15, default random
  functionalCount?: 2 | 3; // 2 or 3, default random
  preferredType?: 'amrap' | 'for_time' | 'emom' | 'random';
  intensity?: 'moderate' | 'high' | 'beast';
  bodyweightOnly?: boolean;
  variants?: readonly ExerciseVariant[];
  allowConditional?: boolean;
}

function getRandomElement<T>(array: readonly T[]): T {
  return array[Math.floor(Math.random() * array.length)];
}

function buildMovementFromCandidate(
  candidate: MetconCandidate,
  durationMin: number,
  type: 'amrap' | 'for_time' | 'emom',
  preferCalories: boolean = false
): MetconMovementItem {
  let chosenPrescription = preferCalories
    ? candidate.prescriptions.find(p => p.unit === 'calorie')
    : candidate.prescriptions.find(p => p.unit === 'ripetizioni');

  if (!chosenPrescription) {
    chosenPrescription =
      candidate.prescriptions.find(p => p.unit === 'metri') ||
      candidate.prescriptions.find(p => p.unit === 'secondi') ||
      candidate.prescriptions[0];
  }

  if (chosenPrescription) {
    const scaledVal = scalePrescriptionForDuration(chosenPrescription, durationMin, type);
    return {
      variantId: candidate.variantId,
      name: candidate.name,
      repsOrDist: formatPrescriptionLabel(chosenPrescription.unit, scaledVal, candidate.defaultWeightKg),
      repsNum: chosenPrescription.unit === 'ripetizioni' ? scaledVal : undefined,
      caloriesKcal: chosenPrescription.unit === 'calorie' ? scaledVal : undefined,
      distanceMeters: chosenPrescription.unit === 'metri' ? scaledVal : undefined,
      weightKg: candidate.defaultWeightKg,
      note: candidate.note
    };
  }

  const fallbackReps = durationMin <= 10 ? 10 : durationMin >= 14 ? 15 : 12;
  const label = candidate.defaultWeightKg
    ? `${fallbackReps} rip (${candidate.defaultWeightKg} kg)`
    : `${fallbackReps} rip`;

  return {
    variantId: candidate.variantId,
    name: candidate.name,
    repsOrDist: label,
    repsNum: fallbackReps,
    weightKg: candidate.defaultWeightKg,
    note: candidate.note
  };
}

/**
 * Generates a randomized Metcon following domain programming rules:
 * - 1 Cardio movement with scaled prescription (target calories / meters / reps)
 * - 2 or 3 Functional exercises with balanced complementary movement patterns
 * - Duration randomly in the range 9 to 15 minutes (or specified)
 * - Drawn from valid, auto-eligible catalog candidates
 */
export function generateRandomMetcon(options: GeneratorOptions = {}): GeneratedMetcon {
  // 1. Duration in range 9 to 15 minutes
  const availableDurations = [9, 10, 11, 12, 13, 14, 15];
  const durationMin =
    options.durationMin && options.durationMin >= 9 && options.durationMin <= 15
      ? options.durationMin
      : getRandomElement(availableDurations);

  // 2. Type: amrap, for_time, emom
  let type: 'amrap' | 'for_time' | 'emom';
  if (options.preferredType && options.preferredType !== 'random') {
    type = options.preferredType;
  } else {
    const types: ('amrap' | 'for_time' | 'emom')[] = ['amrap', 'amrap', 'for_time', 'emom'];
    type = getRandomElement(types);
  }

  // 3. Adapt candidate pools from catalog
  const pools = adaptMetconCandidates(options.variants, {
    bodyweightOnly: options.bodyweightOnly,
    format: type,
    allowConditional: options.allowConditional,
    intensity: options.intensity
  });

  const {
    cardioCandidates,
    functionalCandidates,
    powerOverheadCandidates,
    hipsLegsCandidates,
    gymnasticsCoreCandidates
  } = pools;

  const usedVariantIds = new Set<string>();

  // Safe fallback if catalog or filtered pools have no candidates
  if (cardioCandidates.length === 0 && functionalCandidates.length === 0) {
    const placeholderMovement: MetconMovementItem = {
      name: 'Nessun esercizio disponibile',
      repsOrDist: '0',
      note: 'Nessun esercizio a catalogo soddisfa i filtri selezionati'
    };
    return {
      id: `metcon_gen_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      title: options.bodyweightOnly ? 'Metcon · Corpo libero' : 'Metcon',
      type,
      durationMin,
      timeCapSec: durationMin * 60,
      cardioMovement: placeholderMovement,
      functionalMovements: [],
      allMovements: [placeholderMovement],
      instructions: 'Nessun esercizio disponibile nel catalogo per generare il Metcon con i filtri correnti.'
    };
  }

  // 4. Select 1 Cardio Movement
  let cardioMovement: MetconMovementItem;
  if (cardioCandidates.length > 0) {
    const cardioCand = getRandomElement(cardioCandidates);
    usedVariantIds.add(cardioCand.variantId);
    cardioMovement = buildMovementFromCandidate(cardioCand, durationMin, type, true);
  } else {
    // If cardio pool is empty but functional is available, pick lead functional candidate
    const leadCand = getRandomElement(functionalCandidates);
    usedVariantIds.add(leadCand.variantId);
    cardioMovement = buildMovementFromCandidate(leadCand, durationMin, type, false);
  }

  // 5. Select 2 or 3 Functional Movements
  const requestedFunctionalCount: 2 | 3 =
    options.functionalCount || (Math.random() > 0.45 ? 3 : 2);

  const selectedFunctionalCandidates: MetconCandidate[] = [];

  const pickCandidate = (pool: readonly MetconCandidate[]): MetconCandidate | null => {
    const availableFromPool = pool.filter(c => !usedVariantIds.has(c.variantId));
    if (availableFromPool.length > 0) {
      const picked = getRandomElement(availableFromPool);
      usedVariantIds.add(picked.variantId);
      return picked;
    }
    const availableGeneral = functionalCandidates.filter(c => !usedVariantIds.has(c.variantId));
    if (availableGeneral.length > 0) {
      const picked = getRandomElement(availableGeneral);
      usedVariantIds.add(picked.variantId);
      return picked;
    }
    if (pool.length > 0) {
      return getRandomElement(pool);
    }
    if (functionalCandidates.length > 0) {
      return getRandomElement(functionalCandidates);
    }
    return null;
  };

  const powerPool =
    powerOverheadCandidates.length > 0 ? powerOverheadCandidates : functionalCandidates;
  const legsPool =
    hipsLegsCandidates.length > 0 ? hipsLegsCandidates : functionalCandidates;
  const gymnasticsPool =
    gymnasticsCoreCandidates.length > 0 ? gymnasticsCoreCandidates : functionalCandidates;

  // Pick 1 from Power / Overhead
  const powerCand = pickCandidate(powerPool);
  if (powerCand) selectedFunctionalCandidates.push(powerCand);

  if (requestedFunctionalCount === 2) {
    // Pick 1 from either legs or gymnastics
    const otherPool = Math.random() > 0.5 ? legsPool : gymnasticsPool;
    const secondCand = pickCandidate(otherPool);
    if (secondCand) selectedFunctionalCandidates.push(secondCand);
  } else {
    // Pick 1 from legs AND 1 from gymnastics
    const legsCand = pickCandidate(legsPool);
    if (legsCand) selectedFunctionalCandidates.push(legsCand);

    const gymnasticsCand = pickCandidate(gymnasticsPool);
    if (gymnasticsCand) selectedFunctionalCandidates.push(gymnasticsCand);
  }

  const functionalMovements: MetconMovementItem[] = selectedFunctionalCandidates.map(cand =>
    buildMovementFromCandidate(cand, durationMin, type, false)
  );

  // Combine movements: Cardio first, then functional exercises
  const allMovements = [cardioMovement, ...functionalMovements];

  // Title and configuration details
  let title = '';
  let targetRounds: number | undefined;
  let emomIntervalSec: number | undefined;
  const timeCapSec = durationMin * 60;

  if (type === 'amrap') {
    title = `AMRAP ${durationMin}'`;
  } else if (type === 'for_time') {
    const rounds = durationMin <= 10 ? 3 : durationMin <= 13 ? 4 : 5;
    targetRounds = rounds;
    title = `${rounds} Giri a Tempo (Cap ${durationMin}')`;
  } else {
    const stationsCount = allMovements.length;
    const calcRounds = Math.floor(durationMin / stationsCount);
    targetRounds = Math.max(2, calcRounds);
    emomIntervalSec = 60;
    title = `EMOM ${durationMin}' (${stationsCount} Stazioni)`;
  }
  if (options.bodyweightOnly) {
    title += ' · Corpo libero';
  }

  const instructions =
    type === 'amrap'
      ? `Esegui il massimo numero di giri completi in ${durationMin} minuti. Gestisci il cardio (${cardioMovement.repsOrDist}) a ritmo sostenuto ma costante (RPE 8) per non bruciarti nei primi minuti.`
      : type === 'for_time'
      ? `Completa i ${targetRounds || 4} giri nel minor tempo possibile entro il time cap di ${durationMin} minuti. Punta a completare ogni giro sotto i ${Math.floor(durationMin / (targetRounds || 4))} minuti.`
      : `Ogni minuto al minuto (EMOM): minuto 1 cardio (${cardioMovement.repsOrDist}), minuti successivi un esercizio funzionale a rotazione per ${durationMin} minuti totali.`;

  return {
    id: `metcon_gen_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    title,
    type,
    durationMin,
    timeCapSec,
    targetRounds,
    emomIntervalSec,
    cardioMovement,
    functionalMovements,
    allMovements,
    instructions
  };
}

/**
 * Converts a GeneratedMetcon to MetconResultLog for direct workout activation
 */
export function toMetconResultLog(gen: GeneratedMetcon): MetconResultLog {
  return {
    title: gen.title,
    type: gen.type,
    movements: gen.allMovements.map(m => ({ ...m })),
    roundsCompleted: 0,
    partialReps: 0,
    elapsedTimeSec: 0,
    sensations: '',
    instructions: gen.instructions,
    timeCapSec: gen.timeCapSec,
    targetRounds: gen.targetRounds,
    emomIntervalSec: gen.emomIntervalSec
  };
}

/**
 * Converts a GeneratedMetcon to MetconConfig for routine saving
 */
export function toMetconConfig(gen: GeneratedMetcon): MetconConfig {
  return {
    id: gen.id,
    title: gen.title,
    type: gen.type,
    durationSec: gen.timeCapSec,
    targetRounds: gen.targetRounds,
    timeCapSec: gen.timeCapSec,
    emomIntervalSec: gen.emomIntervalSec,
    movements: gen.allMovements.map(m => ({ ...m })),
    instructions: gen.instructions
  };
}
