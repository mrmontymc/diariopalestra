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
  cardioMovement?: MetconMovementItem;
  functionalMovements: MetconMovementItem[];
  allMovements: MetconMovementItem[];
  instructions: string;
  status: 'complete' | 'insufficient_candidates' | 'missing_cardio';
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
): MetconMovementItem | null {
  let chosenPrescription: (typeof candidate.prescriptions)[number] | undefined;

  if (preferCalories) {
    chosenPrescription = candidate.prescriptions.find(p => p.unit === 'calorie');
  } else {
    chosenPrescription = candidate.prescriptions.find(p => p.unit === 'ripetizioni');
  }

  if (!chosenPrescription) {
    chosenPrescription =
      candidate.prescriptions.find(p => p.unit === 'metri') ||
      candidate.prescriptions.find(p => p.unit === 'secondi') ||
      candidate.prescriptions.find(p => p.unit === 'calorie') ||
      candidate.prescriptions.find(p => p.unit === 'ripetizioni');
  }

  // Never invent numbers: if candidate has no valid prescription, return null
  if (!chosenPrescription) {
    return null;
  }

  const scaledVal = scalePrescriptionForDuration(chosenPrescription, durationMin, type);
  if (scaledVal === null) {
    return null;
  }
  return {
    variantId: candidate.variantId,
    name: candidate.name,
    repsOrDist: formatPrescriptionLabel(chosenPrescription.unit, scaledVal),
    prescriptionUnit: chosenPrescription.unit,
    repsNum: chosenPrescription.unit === 'ripetizioni' ? scaledVal : undefined,
    caloriesKcal: chosenPrescription.unit === 'calorie' ? scaledVal : undefined,
    distanceMeters: chosenPrescription.unit === 'metri' ? scaledVal : undefined,
    weightKg: undefined, // Explicitly no arbitrary automatic loads
    note: candidate.note
  };
}

/**
 * Generates a randomized Metcon following domain programming rules:
 * - 1 Cardio movement with scaled prescription (target calories / meters / reps)
 * - 2 or 3 Functional exercises with balanced complementary movement patterns
 * - Duration randomly in the range 9 to 15 minutes (or specified)
 * - Drawn from valid, auto-eligible catalog candidates
 * - Guaranteed global uniqueness (0 duplicate variants)
 * - Controlled failure status without fake placeholders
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

  // 4. Strict check for cardio pool: NEVER substitute with a functional candidate!
  if (cardioCandidates.length === 0) {
    return {
      id: `metcon_gen_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      title: 'Metcon incompleto (cardio assente)',
      type,
      durationMin,
      timeCapSec: durationMin * 60,
      cardioMovement: undefined,
      functionalMovements: [],
      allMovements: [],
      instructions: 'Nessun esercizio cardio compatibile nel catalogo per i filtri selezionati.',
      status: 'missing_cardio'
    };
  }

  const usedVariantIds = new Set<string>();

  // Select 1 Cardio Movement
  let cardioMovement: MetconMovementItem | undefined;
  const availableCardio = [...cardioCandidates];
  while (availableCardio.length > 0 && !cardioMovement) {
    const cand = getRandomElement(availableCardio);
    const index = availableCardio.indexOf(cand);
    availableCardio.splice(index, 1);

    const mov = buildMovementFromCandidate(cand, durationMin, type, true);
    if (mov) {
      cardioMovement = mov;
      usedVariantIds.add(cand.variantId);
    }
  }

  if (!cardioMovement) {
    return {
      id: `metcon_gen_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      title: 'Metcon incompleto (cardio assente)',
      type,
      durationMin,
      timeCapSec: durationMin * 60,
      cardioMovement: undefined,
      functionalMovements: [],
      allMovements: [],
      instructions: 'Nessun candidato cardio possiede prescrizioni valide per generare il Metcon.',
      status: 'missing_cardio'
    };
  }

  // 5. Select Functional Movements (minimum 2 distinct functional movements)
  const availableUniqueFunctional = functionalCandidates.filter(c => !usedVariantIds.has(c.variantId));
  if (availableUniqueFunctional.length < 2) {
    return {
      id: `metcon_gen_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      title: 'Metcon incompleto (candidati insufficienti)',
      type,
      durationMin,
      timeCapSec: durationMin * 60,
      cardioMovement: undefined,
      functionalMovements: [],
      allMovements: [],
      instructions: 'Candidati funzionali insufficienti nel catalogo per generare un WOD con movimenti unici.',
      status: 'insufficient_candidates'
    };
  }

  const requestedCount: 2 | 3 = options.functionalCount || (Math.random() > 0.45 ? 3 : 2);
  const targetCount = Math.min(requestedCount, availableUniqueFunctional.length >= 3 ? 3 : 2);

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
    // NEVER RETURN DUPLICATES!
    return null;
  };

  const powerPool = powerOverheadCandidates.length > 0 ? powerOverheadCandidates : functionalCandidates;
  const legsPool = hipsLegsCandidates.length > 0 ? hipsLegsCandidates : functionalCandidates;
  const gymnasticsPool = gymnasticsCoreCandidates.length > 0 ? gymnasticsCoreCandidates : functionalCandidates;

  // Pick 1 from Power / Overhead
  const powerCand = pickCandidate(powerPool);
  if (powerCand) selectedFunctionalCandidates.push(powerCand);

  if (targetCount === 2) {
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

  // If still below minimum 2 due to pool distribution, fill from available general
  while (selectedFunctionalCandidates.length < targetCount) {
    const extraCand = pickCandidate(functionalCandidates);
    if (!extraCand) break;
    selectedFunctionalCandidates.push(extraCand);
  }

  // Convert to MetconMovementItem without arbitrary fallbacks
  const functionalMovements: MetconMovementItem[] = [];
  for (const cand of selectedFunctionalCandidates) {
    const mov = buildMovementFromCandidate(cand, durationMin, type, false);
    if (mov) {
      functionalMovements.push(mov);
    }
  }

  // Strict check: must have at least 2 valid functional movements
  if (functionalMovements.length < 2) {
    return {
      id: `metcon_gen_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      title: 'Metcon incompleto (candidati insufficienti)',
      type,
      durationMin,
      timeCapSec: durationMin * 60,
      cardioMovement: undefined,
      functionalMovements: [],
      allMovements: [],
      instructions: 'Candidati funzionali insufficienti nel catalogo per generare un WOD con movimenti unici.',
      status: 'insufficient_candidates'
    };
  }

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
    instructions,
    status: 'complete'
  };
}

/**
 * Converts a GeneratedMetcon to MetconResultLog for direct workout activation
 */
export function toMetconResultLog(gen: GeneratedMetcon): MetconResultLog {
  if (gen.status !== 'complete') {
    throw new Error(`Impossibile convertire in MetconResultLog un Metcon incompleto (stato: ${gen.status})`);
  }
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
  if (gen.status !== 'complete') {
    throw new Error(`Impossibile convertire in MetconConfig un Metcon incompleto (stato: ${gen.status})`);
  }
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
