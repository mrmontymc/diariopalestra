import {
  ExerciseVariant,
  MetconEmomMode,
  MetconMovementItem,
  MetconPrescriptionUnit
} from '../types/workout';
import { normalizeRedundancyGroup } from './metconCatalog';
import {
  evaluateCandidateHardConstraints,
  type MetconHardFilterContext
} from './metconHardFilter';
import {
  evaluateEmomTemporalFeasibility,
  parsePrescribedSecondsValue,
  tryComputeEmomTiming,
  VALID_METCON_EMOM_MODES
} from './metconTiming';
import { requiresDurationEqualsTimeCap } from './metconDurationPolicy';
import type {
  GeneratedMetcon,
  MetconCardioPolicy,
  MetconSupportedGeneratorFormat
} from './metconGenerator';

export interface MetconValidationContext {
  requestedDurationMin?: number;
  expectedFormat?: MetconSupportedGeneratorFormat;
  expectedEmomMode?: MetconEmomMode;
  expectedEmomIntervalSec?: number;
  cardioPolicy?: MetconCardioPolicy;
  hardFilterContext: MetconHardFilterContext;
  sourceVariants: readonly ExerciseVariant[];
}

export interface MetconValidationResult {
  ok: boolean;
  errors: string[];
}

const VALID_UNITS: ReadonlySet<MetconPrescriptionUnit> = new Set([
  'ripetizioni',
  'calorie',
  'metri',
  'secondi'
]);

function validateMovementItem(
  mov: MetconMovementItem,
  index: number,
  errors: string[]
): void {
  const label = `Movimento[${index}]`;
  if (!mov || typeof mov !== 'object') {
    errors.push(`${label}: oggetto movimento non valido.`);
    return;
  }
  if (typeof mov.variantId !== 'string' || mov.variantId.trim().length === 0) {
    errors.push(`${label}: variantId mancante o non valido.`);
  }
  if (typeof mov.name !== 'string' || mov.name.trim().length === 0) {
    errors.push(`${label}: name mancante o non valido.`);
  }
  if (typeof mov.repsOrDist !== 'string' || mov.repsOrDist.trim().length === 0) {
    errors.push(`${label}: repsOrDist mancante o vuoto.`);
  }
  if (!mov.prescriptionUnit || !VALID_UNITS.has(mov.prescriptionUnit)) {
    errors.push(`${label}: prescriptionUnit mancante o non valido (${String(mov.prescriptionUnit)}).`);
    return;
  }

  switch (mov.prescriptionUnit) {
    case 'ripetizioni':
      if (typeof mov.repsNum !== 'number' || !Number.isFinite(mov.repsNum) || mov.repsNum <= 0) {
        errors.push(`${label}: repsNum non valido per unità 'ripetizioni'.`);
      }
      if (
        mov.caloriesKcal !== undefined ||
        mov.distanceMeters !== undefined ||
        mov.durationSec !== undefined
      ) {
        errors.push(`${label}: campi numerici incoerenti con unità 'ripetizioni'.`);
      }
      break;
    case 'calorie':
      if (
        typeof mov.caloriesKcal !== 'number' ||
        !Number.isFinite(mov.caloriesKcal) ||
        mov.caloriesKcal <= 0
      ) {
        errors.push(`${label}: caloriesKcal non valido per unità 'calorie'.`);
      }
      if (
        mov.repsNum !== undefined ||
        mov.distanceMeters !== undefined ||
        mov.durationSec !== undefined
      ) {
        errors.push(`${label}: campi numerici incoerenti con unità 'calorie'.`);
      }
      break;
    case 'metri':
      if (
        typeof mov.distanceMeters !== 'number' ||
        !Number.isFinite(mov.distanceMeters) ||
        mov.distanceMeters <= 0
      ) {
        errors.push(`${label}: distanceMeters non valido per unità 'metri'.`);
      }
      if (
        mov.repsNum !== undefined ||
        mov.caloriesKcal !== undefined ||
        mov.durationSec !== undefined
      ) {
        errors.push(`${label}: campi numerici incoerenti con unità 'metri'.`);
      }
      break;
    case 'secondi': {
      if (
        mov.repsNum !== undefined ||
        mov.caloriesKcal !== undefined ||
        mov.distanceMeters !== undefined
      ) {
        errors.push(`${label}: campi numerici incoerenti con unità 'secondi'.`);
      }
      let validDurationSec: number | null = null;
      if (mov.durationSec !== undefined) {
        if (
          typeof mov.durationSec !== 'number' ||
          !Number.isFinite(mov.durationSec) ||
          mov.durationSec <= 0
        ) {
          errors.push(`${label}: durationSec non valido per unità 'secondi'.`);
        } else {
          validDurationSec = mov.durationSec;
        }
      }
      const parsedSec =
        typeof mov.repsOrDist === 'string' ? parsePrescribedSecondsValue(mov.repsOrDist) : null;
      if (parsedSec === null) {
        errors.push(`${label}: durata in secondi non interpretabile (${String(mov.repsOrDist)}).`);
      } else if (
        validDurationSec !== null &&
        Math.abs(validDurationSec - parsedSec) > 1e-6
      ) {
        errors.push(
          `${label}: durationSec (${validDurationSec}) non coerente con repsOrDist (${parsedSec}s).`
        );
      }
      break;
    }
  }
}

/**
 * Pure, non-mutating final validator run on a generated METCON candidate before
 * returning `status: 'complete'`. Verifies format, requested vs effective duration,
 * EMOM timing & mode coherence, prescription unit/value integrity, uniqueness,
 * and Hard Filter compliance.
 */
export function validateGeneratedMetcon(
  candidate: GeneratedMetcon,
  context: MetconValidationContext
): MetconValidationResult {
  const errors: string[] = [];

  if (!candidate || typeof candidate !== 'object') {
    return { ok: false, errors: ['Risultato generato assente o non valido.'] };
  }

  if (candidate.status !== 'complete') {
    errors.push(`Stato risultato non completo: ${String(candidate.status)}.`);
  }

  if (
    candidate.type !== 'amrap' &&
    candidate.type !== 'for_time' &&
    candidate.type !== 'emom'
  ) {
    errors.push(`Formato METCON non supportato: ${String(candidate.type)}.`);
  }

  if (context.expectedFormat !== undefined && candidate.type !== context.expectedFormat) {
    errors.push(
      `Formato generato (${candidate.type}) non coerente con il formato richiesto (${context.expectedFormat}).`
    );
  }

  if (typeof candidate.durationMin !== 'number' || !Number.isFinite(candidate.durationMin) || candidate.durationMin <= 0) {
    errors.push(`Durata effettiva non valida (${String(candidate.durationMin)}).`);
  }

  if (typeof candidate.timeCapSec !== 'number' || !Number.isFinite(candidate.timeCapSec) || candidate.timeCapSec <= 0) {
    errors.push(`timeCapSec non valido (${String(candidate.timeCapSec)}).`);
  }

  if (
    Number.isFinite(candidate.durationMin) &&
    Number.isFinite(candidate.timeCapSec) &&
    Math.abs(candidate.timeCapSec - candidate.durationMin * 60) > 1e-6
  ) {
    // Domain invariant for amrap/emom (window/total duration === timeCapSec).
    // For legacy GeneratedMetcon `for_time`, `durationMin` currently stores the cap in minutes
    // (NOT a prescribed duration); domain-level `MetconTimingContract` keeps them distinct.
    const isLegacyForTimeCap = candidate.type === 'for_time';
    if (
      (candidate.type === 'amrap' || candidate.type === 'emom') &&
      requiresDurationEqualsTimeCap(candidate.type)
    ) {
      errors.push(
        `Incoerenza interna tra durationMin (${candidate.durationMin}) e timeCapSec (${candidate.timeCapSec}).`
      );
    } else if (isLegacyForTimeCap) {
      errors.push(
        `Incoerenza interna nel time cap For Time: durationMin (${candidate.durationMin}) vs timeCapSec (${candidate.timeCapSec}).`
      );
    }
  }

  if (context.requestedDurationMin !== undefined) {
    if (
      !Number.isFinite(context.requestedDurationMin) ||
      Math.abs(candidate.durationMin - context.requestedDurationMin) > 1e-6
    ) {
      errors.push(
        `Durata effettiva (${candidate.durationMin} min) non coerente con durata richiesta (${context.requestedDurationMin} min).`
      );
    }
  }

  if (!Array.isArray(candidate.functionalMovements) || candidate.functionalMovements.length < 2) {
    errors.push('Sono richiesti almeno 2 movimenti funzionali validi.');
  }

  if (!Array.isArray(candidate.allMovements) || candidate.allMovements.length < 2) {
    errors.push('Lista allMovements assente o insufficiente (< 2 movimenti).');
  } else if (Array.isArray(candidate.functionalMovements)) {
    const expectedAll = candidate.cardioMovement
      ? [candidate.cardioMovement, ...candidate.functionalMovements]
      : [...candidate.functionalMovements];

    if (candidate.allMovements.length !== expectedAll.length) {
      errors.push('Incoerenza tra allMovements e cardioMovement + functionalMovements.');
    } else {
      for (let i = 0; i < expectedAll.length; i++) {
        if (
          candidate.allMovements[i]?.variantId !== expectedAll[i]?.variantId ||
          candidate.allMovements[i]?.repsOrDist !== expectedAll[i]?.repsOrDist ||
          candidate.allMovements[i]?.prescriptionUnit !== expectedAll[i]?.prescriptionUnit ||
          candidate.allMovements[i]?.durationSec !== expectedAll[i]?.durationSec
        ) {
          errors.push(`allMovements[${i}] non corrisponde a cardio/functionalMovements.`);
        }
      }
    }
  }

  if (context.cardioPolicy === 'required' && !candidate.cardioMovement) {
    errors.push('cardioMovement mancante con cardioPolicy="required".');
  }

  const allMovements = Array.isArray(candidate.allMovements) ? candidate.allMovements : [];
  for (let i = 0; i < allMovements.length; i++) {
    validateMovementItem(allMovements[i], i, errors);
  }

  // Format-specific structural & timing checks
  if (candidate.type === 'emom') {
    if (!candidate.emomMode || !VALID_METCON_EMOM_MODES.has(candidate.emomMode)) {
      errors.push(`emomMode mancante o non valido (${String(candidate.emomMode)}).`);
    }
    if (
      context.expectedEmomMode !== undefined &&
      candidate.emomMode !== context.expectedEmomMode
    ) {
      errors.push(
        `emomMode generato (${String(candidate.emomMode)}) diverso da quello richiesto (${context.expectedEmomMode}).`
      );
    }
    if (
      typeof candidate.emomIntervalSec !== 'number' ||
      !Number.isInteger(candidate.emomIntervalSec) ||
      candidate.emomIntervalSec <= 0
    ) {
      errors.push(`emomIntervalSec non valido (${String(candidate.emomIntervalSec)}).`);
    }
    if (
      context.expectedEmomIntervalSec !== undefined &&
      candidate.emomIntervalSec !== context.expectedEmomIntervalSec
    ) {
      errors.push(
        `emomIntervalSec generato (${String(candidate.emomIntervalSec)}) diverso da quello richiesto (${context.expectedEmomIntervalSec}).`
      );
    }
    if (
      typeof candidate.targetRounds !== 'number' ||
      !Number.isInteger(candidate.targetRounds) ||
      candidate.targetRounds < 1
    ) {
      errors.push(`targetRounds EMOM non valido (${String(candidate.targetRounds)}).`);
    }
    if (
      typeof candidate.emomTotalIntervals !== 'number' ||
      !Number.isInteger(candidate.emomTotalIntervals) ||
      candidate.emomTotalIntervals < 1
    ) {
      errors.push(`emomTotalIntervals EMOM non valido (${String(candidate.emomTotalIntervals)}).`);
    }

    if (
      allMovements.length >= 1 &&
      typeof candidate.targetRounds === 'number' &&
      candidate.emomMode &&
      VALID_METCON_EMOM_MODES.has(candidate.emomMode) &&
      typeof candidate.emomIntervalSec === 'number'
    ) {
      const emomTiming = tryComputeEmomTiming({
        movementsCount: allMovements.length,
        targetRounds: candidate.targetRounds,
        emomIntervalSec: candidate.emomIntervalSec,
        emomMode: candidate.emomMode
      });
      if (!emomTiming.ok) {
        errors.push(`Timing EMOM non valido: ${emomTiming.error}`);
      } else {
        if (emomTiming.value.totalIntervals !== candidate.emomTotalIntervals) {
          errors.push(
            `emomTotalIntervals (${String(candidate.emomTotalIntervals)}) diverso da valore atteso (${emomTiming.value.totalIntervals}).`
          );
        }
        if (Math.abs(emomTiming.value.totalDurationSec - candidate.timeCapSec) > 1e-6) {
          errors.push(
            `timeCapSec (${candidate.timeCapSec}s) incoerente con timing EMOM (${emomTiming.value.totalDurationSec}s).`
          );
        }
        if (Math.abs(emomTiming.value.totalDurationMin - candidate.durationMin) > 1e-6) {
          errors.push(
            `durationMin (${candidate.durationMin}') incoerente con timing EMOM (${emomTiming.value.totalDurationMin}').`
          );
        }

        const temporalEval = evaluateEmomTemporalFeasibility({
          movements: allMovements,
          targetRounds: candidate.targetRounds,
          emomIntervalSec: candidate.emomIntervalSec,
          emomMode: candidate.emomMode
        });
        for (const violation of temporalEval.temporalViolations) {
          errors.push(violation);
        }
      }
    }
  } else if (candidate.type === 'for_time') {
    if (
      typeof candidate.targetRounds !== 'number' ||
      !Number.isInteger(candidate.targetRounds) ||
      candidate.targetRounds < 1
    ) {
      errors.push(`targetRounds non valido per for_time (${String(candidate.targetRounds)}).`);
    }
    if (
      candidate.emomMode !== undefined ||
      candidate.emomIntervalSec !== undefined ||
      candidate.emomTotalIntervals !== undefined
    ) {
      errors.push('Campi EMOM presenti su circuito for_time.');
    }
  } else if (candidate.type === 'amrap') {
    if (candidate.targetRounds !== undefined) {
      errors.push('targetRounds presente su circuito amrap.');
    }
    if (
      candidate.emomMode !== undefined ||
      candidate.emomIntervalSec !== undefined ||
      candidate.emomTotalIntervals !== undefined
    ) {
      errors.push('Campi EMOM presenti su circuito amrap.');
    }
  }

  // Uniqueness & Hard Filter validation
  const variantById = new Map<string, ExerciseVariant>();
  for (const v of context.sourceVariants) {
    if (v && typeof v.id === 'string') {
      variantById.set(v.id, v);
    }
  }

  const seenVariantIds = new Set<string>();
  const seenRedundancyGroups = new Set<string>();
  const allowConditionalForCheck = context.hardFilterContext.allowConditional === true;
  const hardFilterContextForCandidate: MetconHardFilterContext = {
    ...context.hardFilterContext,
    format: candidate.type,
    allowConditional: allowConditionalForCheck
  };

  for (let i = 0; i < allMovements.length; i++) {
    const mov = allMovements[i];
    const id = mov?.variantId;
    if (!id) continue;

    if (seenVariantIds.has(id)) {
      errors.push(`Movimento duplicato rilevato (variantId="${id}").`);
    } else {
      seenVariantIds.add(id);
    }

    const variant = variantById.get(id);
    if (!variant) {
      errors.push(`Variante "${id}" non presente nel catalogo di riferimento.`);
      continue;
    }

    const evalRes = evaluateCandidateHardConstraints(variant, hardFilterContextForCandidate);
    if (!evalRes.admitted) {
      errors.push(
        `Variante "${id}" violerebbe l'Hard Filter (${evalRes.reasons.join(', ')}).`
      );
    }

    const isVariantCardio =
      variant.category === 'cardio' || variant.primaryPattern === 'cyclic_cardio';
    if (candidate.cardioMovement && i === 0 && !isVariantCardio) {
      errors.push(`cardioMovement ("${id}") non è un movimento cardio valido.`);
    }
    if ((!candidate.cardioMovement || i > 0) && isVariantCardio) {
      errors.push(`Movimento funzionale "${id}" è in realtà una variante cardio.`);
    }

    const rg = normalizeRedundancyGroup(variant.metconMetadata?.redundancyGroup);
    if (rg !== null) {
      if (seenRedundancyGroups.has(rg)) {
        errors.push(`Collisione redundancyGroup "${rg}" nella seduta generata.`);
      } else {
        seenRedundancyGroups.add(rg);
      }
    }
  }

  return {
    ok: errors.length === 0,
    errors
  };
}
