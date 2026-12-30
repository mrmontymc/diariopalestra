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
  buildMetconMovementSemanticSnapshot,
  buildUnresolvedMetconMovementSnapshot,
  classifyMetconMovementSemanticSnapshot
} from '../../utils/metconSemanticSnapshot';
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
 * Transitions a non-`interval` draft to another editable protocol while preserving
 * all movements (including > 6 movements), metadata, execution counters, and valid
 * caps (> 35 min preserved verbatim without clamping).
 */
export function computeDraftForProtocolChange(
  current: MetconResultLog,
  nextType: LegacyMetconProtocolType
): MetconResultLog {
  if (current.type === 'interval' || current.type === nextType) {
    return current;
  }

  const base: MetconResultLog = {
    ...current,
    type: nextType,
    movements: current.movements.map(m => ({ ...m })),
    timeCapSec: undefined,
    targetRounds: undefined,
    emomIntervalSec: undefined,
    emomMode: undefined
  };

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
          current.targetRounds && current.targetRounds >= 1 ? current.targetRounds : 3
      };
    case 'emom': {
      const nextRounds =
        current.targetRounds && current.targetRounds >= 1 ? current.targetRounds : 3;
      const nextEmom: MetconResultLog = {
        ...base,
        targetRounds: nextRounds,
        emomIntervalSec: current.type === 'emom' ? current.emomIntervalSec : 60,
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
 * Parses a positive leading integer from legacy `repsOrDist` when explicit `repsNum` is absent.
 */
export function parseLeadingPositiveInteger(text?: string): number | undefined {
  if (typeof text !== 'string') return undefined;
  const match = /^\s*(\d+)\b/.exec(text);
  if (!match) return undefined;
  const parsed = Number(match[1]);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : undefined;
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
 * `variantId` and resolved `semanticSnapshot`.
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

  const base: MetconMovementItem = {
    variantId: variant.id,
    name: variant.name,
    prescriptionUnit: unit,
    repsOrDist: '',
    semanticSnapshot: snapshot
  };

  if (unit === 'metri') {
    return {
      ...base,
      distanceMeters: 200,
      repsOrDist: '200 m'
    };
  }
  if (unit === 'calorie') {
    return {
      ...base,
      caloriesKcal: 15,
      repsOrDist: '15 cal'
    };
  }
  if (unit === 'secondi') {
    return {
      ...base,
      durationSec: 30,
      repsOrDist: '30 s'
    };
  }
  return {
    ...base,
    repsNum: 10,
    repsOrDist: '10 rip'
  };
}

/**
 * Reconciles a movement when its explicit `prescriptionUnit` changes.
 * Clears conflicting numeric fields from other units without performing cross-unit conversions.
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

  if (nextUnit === 'secondi') {
    const parsedSec = parsePrescribedSecondsValue(movement.repsOrDist);
    const seedSec =
      typeof movement.durationSec === 'number' &&
      Number.isFinite(movement.durationSec) &&
      movement.durationSec > 0
        ? movement.durationSec
        : parsedSec ?? 30;
    next.durationSec = seedSec;
    next.repsOrDist = `${seedSec} s`;
    return next;
  }

  if (nextUnit === 'metri') {
    const seedMeters =
      typeof movement.distanceMeters === 'number' &&
      Number.isFinite(movement.distanceMeters) &&
      movement.distanceMeters > 0
        ? movement.distanceMeters
        : 200;
    next.distanceMeters = seedMeters;
    next.repsOrDist = buildRepsOrDistLabelForUnit('metri', seedMeters, movement.weightKg);
    return next;
  }

  if (nextUnit === 'calorie') {
    const seedCalories =
      typeof movement.caloriesKcal === 'number' &&
      Number.isFinite(movement.caloriesKcal) &&
      movement.caloriesKcal > 0
        ? movement.caloriesKcal
        : 15;
    next.caloriesKcal = seedCalories;
    next.repsOrDist = buildRepsOrDistLabelForUnit('calorie', seedCalories, movement.weightKg);
    return next;
  }

  const seedReps =
    typeof movement.repsNum === 'number' &&
    Number.isFinite(movement.repsNum) &&
    movement.repsNum > 0
      ? movement.repsNum
      : parseLeadingPositiveInteger(movement.repsOrDist) ?? 10;
  next.repsNum = seedReps;
  next.repsOrDist = buildRepsOrDistLabelForUnit('ripetizioni', seedReps, movement.weightKg);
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
  } else if (repsOrDistChanged && movement.durationSec !== undefined) {
    const parsedNewSec = parsePrescribedSecondsValue(next.repsOrDist);
    if (parsedNewSec !== null) {
      next.durationSec = parsedNewSec;
    } else {
      delete next.durationSec;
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
 * Validates B3 coherence on a single movement for inline user feedback.
 */
export function getMovementCoherenceWarning(movement: MetconMovementItem): string | null {
  if (movement.durationSec === undefined) {
    return null;
  }
  const unit = inferMovementPrescriptionUnit(movement);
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
  return null;
}

export type EditorTimingValidationResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly error: string };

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
