/**
 * Pure helper utilities for the unified METCON manual editor (UX-2D).
 *
 * Strictly free of React, DOM, Context, and storage dependencies.
 * Preserves:
 * - Zero hardcoded default movements (`new_empty` starts with `movements: []`).
 * - B3 `durationSec` integrity (`> 0`, finite, requires `prescriptionUnit === 'secondi'`,
 *   coherent with `parsePrescribedSecondsValue(repsOrDist)`).
 * - Explicit unit separation with no implicit cross-unit conversions.
 * - Semantic snapshot preservation and unresolved transitions on custom renames.
 * - MCP-3-F `INTERVAL` read-only and non-promotion (`prescribedDurationSec` != `timeCapSec`).
 */

import type {
  ExerciseVariant,
  LegacyMetconProtocolType,
  MetconMovementItem,
  MetconPrescriptionUnit,
  MetconProtocolType,
  MetconResultLog
} from '../../types/workout';
import { buildIntervalExecutionPlan } from '../../utils/intervalEngine';
import {
  isPrescriptionParityValid,
  requiresEvenRepCount
} from '../../utils/metconCatalog';
import {
  buildMetconMovementSemanticSnapshot,
  buildUnresolvedMetconMovementSnapshot,
  classifyMetconMovementSemanticSnapshot
} from '../../utils/metconSemanticSnapshot';
import {
  validateMetconDraftFields,
  type MetconFieldErrorMap
} from '../../utils/metconInputValidation';
import {
  AMRAP_DEFAULT_DURATION_SEC,
  ROUNDS_CAP_DEFAULT_WINDOW_SEC,
  TABATA_CYCLE_SEC,
  TABATA_DEFAULT_ROUNDS,
  parsePrescribedSecondsValue,
  resolveEffectiveEmomMode,
  resolveTabataTimingForRuntime,
  syncMovementWeightInRepsText,
  tryComputeEmomTiming
} from '../../utils/metconTiming';

export interface ProtocolOptionMeta {
  readonly id: LegacyMetconProtocolType;
  readonly label: string;
  readonly shortDesc: string;
}

export const EDITABLE_PROTOCOL_OPTIONS: readonly ProtocolOptionMeta[] = [
  { id: 'amrap', label: 'AMRAP', shortDesc: 'Massimi giri in finestra fissa' },
  { id: 'for_time', label: 'For Time', shortDesc: 'Completa il lavoro nel minor tempo' },
  { id: 'rounds_cap', label: 'Rounds Cap', shortDesc: 'Giri a tempo con finestra massima' },
  { id: 'emom', label: 'EMOM', shortDesc: 'Lavoro allo scadere di ogni intervallo' },
  { id: 'tabata', label: 'Tabata', shortDesc: 'Cicli fissi 20 s lavoro / 10 s recupero' },
  { id: 'free', label: 'Libero', shortDesc: 'Senza timer o limite di tempo fisso' }
];

export const PRESCRIPTION_UNIT_OPTIONS: readonly {
  readonly id: MetconPrescriptionUnit;
  readonly label: string;
}[] = [
  { id: 'ripetizioni', label: 'Ripetizioni' },
  { id: 'metri', label: 'Metri (m)' },
  { id: 'calorie', label: 'Calorie (kcal)' },
  { id: 'secondi', label: 'Secondi (s)' }
];

export function getEditorProtocolLabelIt(type: MetconProtocolType): string {
  switch (type) {
    case 'amrap':
      return 'AMRAP';
    case 'for_time':
      return 'For Time';
    case 'rounds_cap':
      return 'Rounds Cap';
    case 'emom':
      return 'EMOM';
    case 'tabata':
      return 'Tabata';
    case 'interval':
      return 'Intervalli';
    case 'free':
      return 'Libero';
  }
}

export function formatEditorDurationIt(totalSec: number): string {
  if (typeof totalSec !== 'number' || !Number.isFinite(totalSec) || totalSec < 0) {
    return '—';
  }
  const safe = Math.round(totalSec);
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  if (mins === 0) return `${secs} s`;
  if (secs === 0) return `${mins} min`;
  return `${mins} min ${secs} s`;
}

export function getDefaultTitleForProtocol(type: LegacyMetconProtocolType): string {
  switch (type) {
    case 'amrap':
      return 'AMRAP Personalizzato';
    case 'for_time':
      return 'For Time Personalizzato';
    case 'rounds_cap':
      return 'Rounds Cap Personalizzato';
    case 'emom':
      return 'EMOM Personalizzato';
    case 'tabata':
      return 'Tabata Personalizzato';
    case 'free':
      return 'Metcon Libero';
  }
}

/**
 * Builds a genuinely empty manual draft (`movements: []`) for an explicitly chosen protocol.
 * Never injects default movements or invents a `timeCapSec` for `for_time` / `free`.
 */
export function buildEmptyProtocolDraft(
  type: LegacyMetconProtocolType,
  rawTitle?: string
): MetconResultLog {
  const title = (rawTitle ?? '').trim() || getDefaultTitleForProtocol(type);
  const base: MetconResultLog = {
    title,
    type,
    movements: [],
    roundsCompleted: 0,
    partialReps: 0,
    elapsedTimeSec: 0,
    sensations: ''
  };

  switch (type) {
    case 'amrap':
      return {
        ...base,
        timeCapSec: AMRAP_DEFAULT_DURATION_SEC
      };
    case 'rounds_cap':
      return {
        ...base,
        timeCapSec: ROUNDS_CAP_DEFAULT_WINDOW_SEC
      };
    case 'for_time':
      return {
        ...base,
        targetRounds: 3
      };
    case 'emom':
      return {
        ...base,
        targetRounds: 3,
        emomIntervalSec: 60,
        emomMode: 'alternating_station'
      };
    case 'tabata':
      return {
        ...base,
        targetRounds: TABATA_DEFAULT_ROUNDS,
        timeCapSec: TABATA_DEFAULT_ROUNDS * TABATA_CYCLE_SEC
      };
    case 'free':
      return base;
  }
}

/**
 * Transitions a non-`interval` draft to another editable protocol with an atomic reset
 * of runtime execution state (elapsed time, score, status, timer state, sensations),
 * preserving all movements and updating format-specific configuration and title.
 */
export function computeDraftForProtocolChange(
  current: MetconResultLog,
  nextType: LegacyMetconProtocolType
): MetconResultLog {
  if (current.type === 'interval' || current.type === nextType) {
    return current;
  }

  const currentDefaultTitle = getDefaultTitleForProtocol(current.type);
  const trimmedTitle = (current.title ?? '').trim();
  const shouldUpdateTitle =
    !trimmedTitle ||
    trimmedTitle === currentDefaultTitle ||
    trimmedTitle.toLowerCase() === current.type.toLowerCase() ||
    trimmedTitle === 'Tabata' ||
    trimmedTitle === 'AMRAP' ||
    trimmedTitle === 'EMOM' ||
    trimmedTitle === 'For Time' ||
    trimmedTitle === 'Rounds Cap' ||
    trimmedTitle === 'Giri a tempo' ||
    trimmedTitle === 'Metcon Libero' ||
    trimmedTitle === 'Libero';

  const nextTitle = shouldUpdateTitle
    ? getDefaultTitleForProtocol(nextType)
    : current.title;

  const base: MetconResultLog = {
    ...current,
    title: nextTitle,
    type: nextType,
    movements: Array.isArray(current.movements) ? current.movements.map(m => ({ ...m })) : [],
    elapsedTimeSec: 0,
    roundsCompleted: 0,
    partialReps: 0,
    sensations: '',
    executionStatus: 'planned'
  };
  delete base.timeCapSec;
  delete base.emomIntervalSec;
  delete base.emomMode;
  delete base.targetRounds;
  delete base.finishedBeforeCap;
  delete base.activeTimerStartedAt;
  delete base.completionRecord;
  delete base.intervalSequence;
  delete base.intervalState;

  const prevPositiveCap =
    typeof current.timeCapSec === 'number' &&
    Number.isFinite(current.timeCapSec) &&
    current.timeCapSec > 0
      ? current.timeCapSec
      : undefined;

  switch (nextType) {
    case 'amrap':
      return {
        ...base,
        targetRounds:
          current.type === 'for_time'
            ? current.targetRounds
            : undefined,
        timeCapSec:
          current.type === 'tabata'
            ? AMRAP_DEFAULT_DURATION_SEC
            : prevPositiveCap ?? AMRAP_DEFAULT_DURATION_SEC
      };
    case 'rounds_cap':
      return {
        ...base,
        timeCapSec:
          current.type === 'tabata'
            ? ROUNDS_CAP_DEFAULT_WINDOW_SEC
            : prevPositiveCap ?? ROUNDS_CAP_DEFAULT_WINDOW_SEC,
        targetRounds:
          current.type === 'rounds_cap' && current.targetRounds && current.targetRounds >= 1
            ? current.targetRounds
            : undefined
      };
    case 'for_time':
      return {
        ...base,
        timeCapSec: current.type === 'for_time' ? prevPositiveCap : undefined,
        targetRounds:
          current.type === 'tabata'
            ? 3
            : current.targetRounds && current.targetRounds >= 1
              ? current.targetRounds
              : 3
      };
    case 'emom': {
      const nextRounds =
        current.type === 'tabata'
          ? 3
          : current.targetRounds && current.targetRounds >= 1
            ? current.targetRounds
            : 3;
      const nextEmom: MetconResultLog = {
        ...base,
        targetRounds: nextRounds,
        emomIntervalSec: current.type === 'emom' && current.emomIntervalSec ? current.emomIntervalSec : 60,
        emomMode:
          current.type === 'emom'
            ? resolveEffectiveEmomMode(current.emomMode)
            : 'alternating_station'
      };
      const timing = tryComputeEmomTiming({
        movementsCount: nextEmom.movements.length,
        targetRounds: nextRounds,
        emomIntervalSec: nextEmom.emomIntervalSec,
        emomMode: nextEmom.emomMode
      });
      if (timing.ok) {
        nextEmom.timeCapSec = timing.value.totalDurationSec;
      }
      return nextEmom;
    }
    case 'tabata': {
      const rounds =
        current.type === 'tabata' && current.targetRounds && current.targetRounds >= 1
          ? current.targetRounds
          : TABATA_DEFAULT_ROUNDS;
      return {
        ...base,
        targetRounds: rounds,
        timeCapSec: rounds * TABATA_CYCLE_SEC
      };
    }
    case 'free':
      return base;
  }
}

/**
 * Keeps `emom` `timeCapSec` synchronized when valid, or clears it if timing is incomplete
 * (never invents a fallback duration when movements are empty or params invalid).
 */
export function syncDraftEmomTimeCap(draft: MetconResultLog): MetconResultLog {
  if (draft.type !== 'emom') return draft;
  const timing = tryComputeEmomTiming({
    movementsCount: draft.movements.length,
    targetRounds: draft.targetRounds ?? 3,
    emomIntervalSec: draft.emomIntervalSec,
    emomMode: draft.emomMode
  });
  return {
    ...draft,
    timeCapSec: timing.ok ? timing.value.totalDurationSec : undefined
  };
}

/**
 * Optional trailing single-weight suffix produced by `buildRepsOrDistLabelForUnit`
 * (e.g. " (20 kg)"). Intentionally NOT accepted for `secondi` to preserve strict B3 parsing.
 */
const OPTIONAL_TRAILING_WEIGHT_PATTERN = '(?:\\s*\\(\\d+(?:[.,]\\d+)?\\s*kg\\))?';

/**
 * Parses an explicit positive integer repetition target from `repsOrDist`
 * (e.g. "15", "15 rip", "15 reps", "15 ripetizioni", optionally followed by "(20 kg)").
 * Returns `null` for free-text/custom prescriptions like "max ripetizioni", "10-12 rip",
 * "21-15-9", or "10 rip per lato".
 */
export function parsePrescribedReps(text?: string): number | null {
  if (typeof text !== 'string') return null;
  const regex = new RegExp(
    `^\\s*(\\d+)(?:\\s*(?:rip|rep|reps|ripetizione|ripetizioni))?${OPTIONAL_TRAILING_WEIGHT_PATTERN}\\s*$`,
    'i'
  );
  const match = regex.exec(text);
  if (!match) return null;
  const parsed = Number(match[1]);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

/**
 * Parses an explicit positive integer distance in meters from `repsOrDist`
 * (e.g. "400 m", "400m", "400 mt", "400 metri", optionally followed by "(20 kg)").
 * Intentionally does NOT convert km or infer ambiguous strings.
 */
export function parsePrescribedDistanceMeters(text?: string): number | null {
  if (typeof text !== 'string') return null;
  const regex = new RegExp(
    `^\\s*(\\d+)\\s*(?:m|mt|metro|metri)${OPTIONAL_TRAILING_WEIGHT_PATTERN}\\s*$`,
    'i'
  );
  const match = regex.exec(text);
  if (!match) return null;
  const parsed = Number(match[1]);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

/**
 * Parses an explicit positive integer calorie target from `repsOrDist`
 * (e.g. "20 cal", "20kcal", "15 calorie", optionally followed by "(20 kg)").
 * Returns `null` for ranges or free-text prescriptions like "max cal".
 */
export function parsePrescribedCalories(text?: string): number | null {
  if (typeof text !== 'string') return null;
  const regex = new RegExp(
    `^\\s*(\\d+)\\s*(?:k?cal|calorie)${OPTIONAL_TRAILING_WEIGHT_PATTERN}\\s*$`,
    'i'
  );
  const match = regex.exec(text);
  if (!match) return null;
  const parsed = Number(match[1]);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

/**
 * Strict per-unit parser for structured prescription synchronization.
 * Reuses `parsePrescribedSecondsValue` verbatim for `'secondi'` (B3 contract).
 */
export function parsePrescribedValueForUnit(
  text: string | undefined,
  unit: MetconPrescriptionUnit
): number | null {
  switch (unit) {
    case 'secondi':
      return parsePrescribedSecondsValue(text);
    case 'metri':
      return parsePrescribedDistanceMeters(text);
    case 'calorie':
      return parsePrescribedCalories(text);
    case 'ripetizioni':
      return parsePrescribedReps(text);
  }
}

/**
 * Infers the display prescription unit without mutating the movement object.
 */
export function inferMovementPrescriptionUnit(
  movement: Pick<
    MetconMovementItem,
    'prescriptionUnit' | 'distanceMeters' | 'caloriesKcal' | 'durationSec' | 'repsOrDist'
  >
): MetconPrescriptionUnit {
  if (
    movement.prescriptionUnit === 'ripetizioni' ||
    movement.prescriptionUnit === 'metri' ||
    movement.prescriptionUnit === 'calorie' ||
    movement.prescriptionUnit === 'secondi'
  ) {
    return movement.prescriptionUnit;
  }
  if (typeof movement.distanceMeters === 'number' && movement.distanceMeters > 0) {
    return 'metri';
  }
  if (typeof movement.caloriesKcal === 'number' && movement.caloriesKcal > 0) {
    return 'calorie';
  }
  if (
    (typeof movement.durationSec === 'number' && movement.durationSec > 0) ||
    parsePrescribedSecondsValue(movement.repsOrDist) !== null
  ) {
    return 'secondi';
  }
  return 'ripetizioni';
}

function formatWeightSuffix(weightKg?: number): string {
  if (typeof weightKg !== 'number' || !Number.isFinite(weightKg) || weightKg <= 0) {
    return '';
  }
  const formatted = Number.isInteger(weightKg)
    ? String(weightKg)
    : String(weightKg).replace(/\.0+$/, '');
  return ` (${formatted} kg)`;
}

function buildRepsOrDistLabelForUnit(
  unit: MetconPrescriptionUnit,
  value: number | undefined,
  weightKg?: number
): string {
  const safeVal =
    typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined;
  const weightSuffix = formatWeightSuffix(weightKg);
  if (unit === 'metri') {
    return safeVal !== undefined ? `${safeVal} m${weightSuffix}` : '';
  }
  if (unit === 'calorie') {
    return safeVal !== undefined ? `${safeVal} cal${weightSuffix}` : '';
  }
  if (unit === 'secondi') {
    // Keep strictly parseable by `parsePrescribedSecondsValue` (no weight suffix) for B3 coherence.
    return safeVal !== undefined ? `${safeVal} s` : '';
  }
  return safeVal !== undefined ? `${safeVal} rip${weightSuffix}` : '';
}

/**
 * Builds a new `MetconMovementItem` from an active catalog variant, preserving
 * `variantId` and resolved `semanticSnapshot`, without inventing default quantities.
 */
export function createMovementFromVariant(
  variant: ExerciseVariant,
  allVariants: readonly ExerciseVariant[]
): MetconMovementItem {
  const unit: MetconPrescriptionUnit =
    variant.defaultUnit === 'metri' ||
    variant.defaultUnit === 'calorie' ||
    variant.defaultUnit === 'secondi'
      ? variant.defaultUnit
      : 'ripetizioni';

  const snapshot = buildMetconMovementSemanticSnapshot({
    variantId: variant.id,
    name: variant.name,
    variants: allVariants
  });

  return {
    variantId: variant.id,
    name: variant.name,
    prescriptionUnit: unit,
    repsOrDist: '',
    semanticSnapshot: snapshot
  };
}

/**
 * Reconciles a movement when its explicit `prescriptionUnit` changes.
 * Clears conflicting numeric fields from other units without performing cross-unit
 * conversions and without injecting fabricated default quantities.
 */
export function reconcileMovementForUnitChange(
  movement: MetconMovementItem,
  nextUnit: MetconPrescriptionUnit
): MetconMovementItem {
  const next: MetconMovementItem = {
    ...movement,
    prescriptionUnit: nextUnit
  };
  delete next.repsNum;
  delete next.distanceMeters;
  delete next.caloriesKcal;
  delete next.durationSec;

  const parsedForNextUnit = parsePrescribedValueForUnit(movement.repsOrDist, nextUnit);

  if (nextUnit === 'secondi') {
    if (parsedForNextUnit !== null) {
      next.durationSec = parsedForNextUnit;
      next.repsOrDist = buildRepsOrDistLabelForUnit('secondi', parsedForNextUnit);
    } else {
      next.repsOrDist = '';
    }
    return next;
  }

  if (nextUnit === 'metri') {
    if (parsedForNextUnit !== null) {
      next.distanceMeters = parsedForNextUnit;
      next.repsOrDist = buildRepsOrDistLabelForUnit(
        'metri',
        parsedForNextUnit,
        movement.weightKg
      );
    } else {
      next.repsOrDist = '';
    }
    return next;
  }

  if (nextUnit === 'calorie') {
    if (parsedForNextUnit !== null) {
      next.caloriesKcal = parsedForNextUnit;
      next.repsOrDist = buildRepsOrDistLabelForUnit(
        'calorie',
        parsedForNextUnit,
        movement.weightKg
      );
    } else {
      next.repsOrDist = '';
    }
    return next;
  }

  if (parsedForNextUnit !== null) {
    next.repsNum = parsedForNextUnit;
    next.repsOrDist = buildRepsOrDistLabelForUnit(
      'ripetizioni',
      parsedForNextUnit,
      movement.weightKg
    );
  } else {
    next.repsOrDist = '';
  }
  return next;
}

/**
 * Updates a movement while enforcing B3 `durationSec` integrity, `weightKg` label sync,
 * and semantic snapshot rules (never fabricates catalog links on rename).
 */
export function computeUpdatedMovement(
  movement: MetconMovementItem,
  patch: Partial<MetconMovementItem>,
  variants: readonly ExerciseVariant[]
): MetconMovementItem {
  if (
    'prescriptionUnit' in patch &&
    patch.prescriptionUnit !== undefined &&
    patch.prescriptionUnit !== inferMovementPrescriptionUnit(movement)
  ) {
    return reconcileMovementForUnitChange(movement, patch.prescriptionUnit);
  }

  const next: MetconMovementItem = { ...movement, ...patch };

  if (
    'weightKg' in patch &&
    !('repsOrDist' in patch) &&
    !Object.is(movement.weightKg, patch.weightKg)
  ) {
    next.repsOrDist = syncMovementWeightInRepsText(movement, patch.weightKg);
  }

  if ('repsNum' in patch && !('repsOrDist' in patch)) {
    const val = patch.repsNum;
    if (val === undefined || val <= 0) {
      delete next.repsNum;
      if (parsePrescribedReps(movement.repsOrDist) !== null) {
        next.repsOrDist = '';
      }
    } else if (Number.isFinite(val)) {
      const rounded = Math.round(val);
      next.repsNum = rounded;
      next.prescriptionUnit = 'ripetizioni';
      delete next.durationSec;
      delete next.distanceMeters;
      delete next.caloriesKcal;
      next.repsOrDist = buildRepsOrDistLabelForUnit('ripetizioni', rounded, next.weightKg);
    }
  }

  if ('distanceMeters' in patch && !('repsOrDist' in patch)) {
    const val = patch.distanceMeters;
    if (val === undefined || val <= 0) {
      delete next.distanceMeters;
      if (parsePrescribedDistanceMeters(movement.repsOrDist) !== null) {
        next.repsOrDist = '';
      }
    } else if (Number.isFinite(val)) {
      const rounded = Math.round(val);
      next.distanceMeters = rounded;
      next.prescriptionUnit = 'metri';
      delete next.durationSec;
      delete next.repsNum;
      delete next.caloriesKcal;
      next.repsOrDist = buildRepsOrDistLabelForUnit('metri', rounded, next.weightKg);
    }
  }

  if ('caloriesKcal' in patch && !('repsOrDist' in patch)) {
    const val = patch.caloriesKcal;
    if (val === undefined || val <= 0) {
      delete next.caloriesKcal;
      if (parsePrescribedCalories(movement.repsOrDist) !== null) {
        next.repsOrDist = '';
      }
    } else if (Number.isFinite(val)) {
      const rounded = Math.round(val);
      next.caloriesKcal = rounded;
      next.prescriptionUnit = 'calorie';
      delete next.durationSec;
      delete next.repsNum;
      delete next.distanceMeters;
      next.repsOrDist = buildRepsOrDistLabelForUnit('calorie', rounded, next.weightKg);
    }
  }

  const hasExplicitDurationSecPatch = 'durationSec' in patch;
  const repsOrDistChanged =
    'repsOrDist' in patch && !Object.is(movement.repsOrDist, patch.repsOrDist);

  if (hasExplicitDurationSecPatch) {
    const patchedDuration = patch.durationSec;
    if (patchedDuration === undefined) {
      delete next.durationSec;
      if (!('repsOrDist' in patch) && parsePrescribedSecondsValue(movement.repsOrDist) !== null) {
        next.repsOrDist = '';
      }
    } else {
      const isValidDuration =
        typeof patchedDuration === 'number' &&
        Number.isFinite(patchedDuration) &&
        patchedDuration > 0;
      if (!isValidDuration) {
        return movement;
      }
      const nextUnit = next.prescriptionUnit ?? inferMovementPrescriptionUnit(next);
      if (nextUnit !== 'secondi') {
        return movement;
      }
      next.prescriptionUnit = 'secondi';
      delete next.repsNum;
      delete next.distanceMeters;
      delete next.caloriesKcal;
      next.durationSec = Math.round(patchedDuration * 100) / 100;
      if (!('repsOrDist' in patch)) {
        next.repsOrDist = buildRepsOrDistLabelForUnit('secondi', next.durationSec);
      } else {
        const parsedNewSec = parsePrescribedSecondsValue(next.repsOrDist);
        if (parsedNewSec !== null && Math.abs(next.durationSec - parsedNewSec) > 1e-6) {
          return movement;
        }
      }
    }
  } else if (repsOrDistChanged) {
    // Synchronize the structured numeric field strictly for the active unit.
    // Non-parseable custom text clears any previous structured numeric value so
    // no contradictory number remains stored alongside the edited target text.
    const activeUnit = next.prescriptionUnit ?? inferMovementPrescriptionUnit(movement);
    const parsedForUnit = parsePrescribedValueForUnit(next.repsOrDist, activeUnit);

    if (activeUnit === 'secondi') {
      delete next.repsNum;
      delete next.distanceMeters;
      delete next.caloriesKcal;
      if (parsedForUnit !== null) {
        next.durationSec = parsedForUnit;
      } else {
        delete next.durationSec;
      }
    } else if (activeUnit === 'metri') {
      delete next.repsNum;
      delete next.caloriesKcal;
      delete next.durationSec;
      if (parsedForUnit !== null) {
        next.distanceMeters = parsedForUnit;
      } else {
        delete next.distanceMeters;
      }
    } else if (activeUnit === 'calorie') {
      delete next.repsNum;
      delete next.distanceMeters;
      delete next.durationSec;
      if (parsedForUnit !== null) {
        next.caloriesKcal = parsedForUnit;
      } else {
        delete next.caloriesKcal;
      }
    } else {
      delete next.distanceMeters;
      delete next.caloriesKcal;
      delete next.durationSec;
      if (parsedForUnit !== null) {
        next.repsNum = parsedForUnit;
      } else {
        delete next.repsNum;
      }
    }
  }

  if (patch.name !== undefined) {
    const classification = classifyMetconMovementSemanticSnapshot(movement.semanticSnapshot);
    const normalizedNewName = patch.name.trim().toLowerCase();
    if (classification.status === 'resolved') {
      const linkedVariant = movement.variantId
        ? variants.find(v => v.id === movement.variantId)
        : undefined;
      const expectedName = (
        linkedVariant?.name ??
        classification.snapshot.originalName ??
        movement.name
      )
        .trim()
        .toLowerCase();
      if (normalizedNewName !== expectedName) {
        next.variantId = undefined;
        next.semanticSnapshot = buildUnresolvedMetconMovementSnapshot({
          originalVariantId: movement.variantId ?? classification.snapshot.resolvedVariantId,
          originalName: patch.name.trim() || undefined
        });
      }
    } else if (classification.status === 'unresolved') {
      next.variantId = undefined;
      if (normalizedNewName !== movement.name.trim().toLowerCase()) {
        next.semanticSnapshot = buildUnresolvedMetconMovementSnapshot({
          originalVariantId: classification.snapshot.originalVariantId ?? movement.variantId,
          originalName: patch.name.trim() || undefined
        });
      }
    } else if (movement.variantId) {
      const linkedVariant = variants.find(v => v.id === movement.variantId);
      const expectedName = (linkedVariant?.name ?? movement.name).trim().toLowerCase();
      if (normalizedNewName !== expectedName) {
        next.variantId = undefined;
      }
    }
  }

  if ('weightKg' in patch && (patch.weightKg === undefined || patch.weightKg <= 0)) {
    delete next.weightKg;
  }

  if ('note' in patch && typeof patch.note === 'string' && patch.note.trim() === '') {
    delete next.note;
  }

  return next;
}

/**
 * Validates coherence between structured numeric fields and `repsOrDist` for all
 * prescription units without mutating the source movement. Strictly preserves B3
 * constraints for `durationSec`.
 */
export function getMovementCoherenceWarning(
  movement: MetconMovementItem,
  variants?: readonly ExerciseVariant[]
): string | null {
  const unit = inferMovementPrescriptionUnit(movement);

  if (movement.durationSec !== undefined) {
    if (unit !== 'secondi') {
      return 'La durata in secondi non è coerente con l’unità selezionata.';
    }
    if (!Number.isFinite(movement.durationSec) || movement.durationSec <= 0) {
      return 'La durata in secondi deve essere maggiore di zero.';
    }
    const parsedSec = parsePrescribedSecondsValue(movement.repsOrDist);
    if (parsedSec !== null && Math.abs(parsedSec - movement.durationSec) > 1e-6) {
      return 'Il testo target indica una durata diversa dal campo Secondi.';
    }
  }

  if (unit === 'metri' && movement.distanceMeters !== undefined) {
    const parsedMeters = parsePrescribedDistanceMeters(movement.repsOrDist);
    if (parsedMeters !== null && parsedMeters !== movement.distanceMeters) {
      return 'Il testo target indica una distanza diversa dal campo Metri.';
    }
  }

  if (unit === 'calorie' && movement.caloriesKcal !== undefined) {
    const parsedCalories = parsePrescribedCalories(movement.repsOrDist);
    if (parsedCalories !== null && parsedCalories !== movement.caloriesKcal) {
      return 'Il testo target indica un valore diverso dal campo Calorie.';
    }
  }

  if (unit === 'ripetizioni' && movement.repsNum !== undefined) {
    const parsedReps = parsePrescribedReps(movement.repsOrDist);
    if (parsedReps !== null && parsedReps !== movement.repsNum) {
      return 'Il testo target indica un numero diverso dal campo Ripetizioni.';
    }
  }

  if (unit === 'ripetizioni' && movement.variantId && variants) {
    const linkedVariant = variants.find(v => v.id === movement.variantId);
    const laterality = linkedVariant?.metconMetadata?.laterality;
    if (requiresEvenRepCount(laterality, 'ripetizioni')) {
      const repValue =
        movement.repsNum !== undefined
          ? movement.repsNum
          : parsePrescribedReps(movement.repsOrDist);
      if (
        repValue !== null &&
        !isPrescriptionParityValid('ripetizioni', repValue, laterality)
      ) {
        return 'Movimento unilaterale o alternato: inserisci un numero pari di ripetizioni per mantenere il lavoro simmetrico sui due lati.';
      }
    }
  }

  return null;
}

export const EMPTY_METCON_MOVEMENTS_MESSAGE =
  'Aggiungi almeno un esercizio per continuare';

export type EditorTimingValidationResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly error: string };

export type EditorDraftApplicabilityResult =
  | { readonly ok: true }
  | {
      readonly ok: false;
      readonly code:
        | 'no_draft'
        | 'empty_movements'
        | 'invalid_movement_name'
        | 'invalid_fields'
        | 'invalid_timing';
      readonly error: string;
    };

/**
 * Validates protocol timing invariants without imposing generator caps
 * (no 6-movement limit, no 35-minute limit).
 */
export function validateEditorDraftTiming(
  draft: MetconResultLog | null
): EditorTimingValidationResult {
  if (!draft) {
    return { ok: true };
  }
  if (draft.type === 'emom') {
    const emom = tryComputeEmomTiming({
      movementsCount: draft.movements.length,
      targetRounds: draft.targetRounds ?? 3,
      emomIntervalSec: draft.emomIntervalSec,
      emomMode: draft.emomMode
    });
    return emom.ok ? { ok: true } : { ok: false, error: emom.error };
  }
  if (draft.type === 'tabata') {
    const tabata = resolveTabataTimingForRuntime({
      targetRounds: draft.targetRounds,
      timeCapSec: draft.timeCapSec
    });
    return tabata.ok ? { ok: true } : { ok: false, error: tabata.error };
  }
  if (draft.type === 'interval') {
    if (!draft.intervalSequence) {
      return {
        ok: false,
        error: 'Blocco a intervalli privo di sequenza valida.'
      };
    }
    const plan = buildIntervalExecutionPlan(draft.intervalSequence);
    return plan.ok
      ? { ok: true }
      : {
          ok: false,
          error: plan.errors[0] || 'Sequenza a intervalli non valida.'
        };
  }
  return { ok: true };
}

/**
 * Checks whether the workspace draft can be applied or started as a workout.
 * Deliberately separated from `validateEditorDraftTiming` so structural emptiness
 * (`movements.length === 0`) is never conflated with protocol timing math.
 * Enforces required movement names, strict numeric bounds, and active UI raw-input errors.
 */
export function validateEditorDraftApplicability(
  draft: MetconResultLog | null,
  externalFieldErrors?: MetconFieldErrorMap,
  options?: { readonly allowCatalogRepCounts?: boolean }
): EditorDraftApplicabilityResult {
  if (!draft) {
    return {
      ok: false,
      code: 'no_draft',
      error: EMPTY_METCON_MOVEMENTS_MESSAGE
    };
  }

  const hasAnyMovement =
    draft.type === 'interval'
      ? draft.movements.length > 0 ||
        Boolean(draft.intervalSequence?.stations.some(st => st.movements.length > 0))
      : draft.movements.length > 0;

  if (!hasAnyMovement) {
    return {
      ok: false,
      code: 'empty_movements',
      error: EMPTY_METCON_MOVEMENTS_MESSAGE
    };
  }

  const fieldValidation = validateMetconDraftFields(draft, externalFieldErrors, options);
  if (!fieldValidation.ok && fieldValidation.firstError) {
    const firstKey = Object.keys(fieldValidation.errors)[0];
    const isMovementNameErr = firstKey?.endsWith(':name');
    return {
      ok: false,
      code: isMovementNameErr ? 'invalid_movement_name' : 'invalid_fields',
      error: fieldValidation.firstError
    };
  }

  const timing = validateEditorDraftTiming(draft);
  if (!timing.ok) {
    return {
      ok: false,
      code: 'invalid_timing',
      error: timing.error
    };
  }

  return { ok: true };
}
