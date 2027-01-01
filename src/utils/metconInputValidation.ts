import type { MetconMovementItem, MetconResultLog } from '../types/workout';
import { EMOM_SUPPORTED_INTERVALS_SEC } from './metconTiming';
import { METRIC_LIMITS } from './numericInputRules';

/**
 * Explicitly documents that the codebase does NOT define a product/domain max length
 * for `MetconResultLog.title` or `MetconConfig.title`.
 * (The only existing text cap in the app is `maxLength={80}` for custom exercise names
 * in `ExerciseFormModal.tsx` / `WorkoutContext.tsx`.)
 * Do NOT invent an arbitrary title cap here without explicit product approval.
 */
export const METCON_TITLE_MAX_LENGTH: number | null = null;

export type StrictParseResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: string; readonly raw: string };

export type MetconFieldErrorMap = Readonly<Record<string, string>>;

export interface StrictIntegerConstraint {
  readonly min: number;
  readonly max: number;
  readonly allowEmpty?: boolean;
  readonly fieldLabel: string;
  readonly unitLabel?: string;
}

export interface StrictDecimalConstraint {
  readonly min: number;
  readonly max: number;
  readonly allowEmpty?: boolean;
  readonly fieldLabel: string;
  readonly unitLabel?: string;
}

export interface MetconFieldValidationSummary {
  readonly ok: boolean;
  readonly errors: Record<string, string>;
  readonly firstError: string | null;
}

function formatUnitSuffix(unitLabel?: string): string {
  return unitLabel ? ` ${unitLabel}` : '';
}

/**
 * Parses a raw user string as a strict integer WITHOUT silent clamping,
 * decimal-separator stripping ("2.5" NEVER becomes "25"), or fallback coercion.
 */
export function parseStrictIntegerInput(
  raw: string,
  constraint: StrictIntegerConstraint
): StrictParseResult<number | undefined> {
  const { min, max, allowEmpty = false, fieldLabel, unitLabel } = constraint;
  const suffix = formatUnitSuffix(unitLabel);
  const trimmed = raw.trim();

  if (trimmed === '') {
    if (allowEmpty) {
      return { ok: true, value: undefined };
    }
    return {
      ok: false,
      raw,
      error: `${fieldLabel}: inserisci un numero intero (intervallo ${min}–${max}${suffix}).`
    };
  }

  // Explicitly reject decimals using either dot or comma (including trailing/leading separators like "2." or ",5").
  if (/^[+-]?\d*[.,]\d*$/.test(trimmed)) {
    return {
      ok: false,
      raw,
      error: `${fieldLabel}: inserisci un numero intero senza decimali (intervallo ${min}–${max}${suffix}).`
    };
  }

  // Explicitly reject negative values when the field requires >= 0.
  if (/^-\d+$/.test(trimmed)) {
    return {
      ok: false,
      raw,
      error: `${fieldLabel}: valore non valido (${trimmed}). Minimo consentito: ${min}${suffix}.`
    };
  }

  // Strictly allow unsigned base-10 digits only. Rejects letters, symbols, spaces, scientific notation ("1e2").
  if (!/^\d+$/.test(trimmed)) {
    return {
      ok: false,
      raw,
      error: `${fieldLabel}: inserisci solo un numero intero valido (intervallo ${min}–${max}${suffix}).`
    };
  }

  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed)) {
    return {
      ok: false,
      raw,
      error: `${fieldLabel}: il valore massimo consentito è ${max}${suffix}.`
    };
  }

  if (parsed < min) {
    return {
      ok: false,
      raw,
      error: `${fieldLabel}: deve essere almeno ${min}${suffix}.`
    };
  }

  if (parsed > max) {
    return {
      ok: false,
      raw,
      error: `${fieldLabel}: il valore massimo consentito è ${max}${suffix}.`
    };
  }

  return { ok: true, value: parsed };
}

/**
 * Parses a raw user string as a strict decimal number (accepting '.' or ',' as decimal separator)
 * WITHOUT silent clamping, character stripping, or fallback coercion.
 */
export function parseStrictDecimalInput(
  raw: string,
  constraint: StrictDecimalConstraint
): StrictParseResult<number | undefined> {
  const { min, max, allowEmpty = false, fieldLabel, unitLabel } = constraint;
  const suffix = formatUnitSuffix(unitLabel);
  const trimmed = raw.trim();

  if (trimmed === '') {
    if (allowEmpty) {
      return { ok: true, value: undefined };
    }
    return {
      ok: false,
      raw,
      error: `${fieldLabel}: inserisci un valore numerico (intervallo ${min}–${max}${suffix}).`
    };
  }

  if (/^-\d*(?:[.,]\d*)?$/.test(trimmed)) {
    return {
      ok: false,
      raw,
      error: `${fieldLabel}: valore non valido (${trimmed}). Minimo consentito: ${min}${suffix}.`
    };
  }

  // Accept valid unsigned decimal numbers with '.' or ',' (reject trailing dot/comma like "12." or multiple separators).
  if (!/^\d+(?:[.,]\d+)?$/.test(trimmed)) {
    return {
      ok: false,
      raw,
      error: `${fieldLabel}: inserisci un valore numerico valido (es. 12 o 12,5; intervallo ${min}–${max}${suffix}).`
    };
  }

  const normalized = trimmed.replace(',', '.');
  const parsed = Number(normalized);
  if (!Number.isFinite(parsed)) {
    return {
      ok: false,
      raw,
      error: `${fieldLabel}: il valore massimo consentito è ${max}${suffix}.`
    };
  }

  if (parsed < min) {
    return {
      ok: false,
      raw,
      error: `${fieldLabel}: deve essere almeno ${min}${suffix}.`
    };
  }

  if (parsed > max) {
    return {
      ok: false,
      raw,
      error: `${fieldLabel}: il valore massimo consentito è ${max}${suffix}.`
    };
  }

  return { ok: true, value: parsed };
}

/**
 * Validates that a Metcon movement name is present and non-empty after trimming.
 */
export function validateMetconMovementName(name: string | undefined, index: number): string | null {
  if (typeof name !== 'string' || name.trim().length === 0) {
    return `Movimento ${index + 1}: il nome dell'esercizio è obbligatorio.`;
  }
  return null;
}

/**
 * Validates a Metcon title without applying any undocumented length cap or truncation.
 */
export function validateMetconTitle(raw: string): StrictParseResult<string> {
  if (typeof raw !== 'string') {
    return {
      ok: false,
      raw: String(raw),
      error: 'Titolo Metcon non valido.'
    };
  }
  if (METCON_TITLE_MAX_LENGTH !== null && raw.length > METCON_TITLE_MAX_LENGTH) {
    return {
      ok: false,
      raw,
      error: `Il titolo non può superare ${METCON_TITLE_MAX_LENGTH} caratteri (${raw.length}/${METCON_TITLE_MAX_LENGTH}).`
    };
  }
  return { ok: true, value: raw };
}

export function getMovementPrimaryConstraint(
  unit: 'ripetizioni' | 'metri' | 'calorie' | 'secondi',
  index: number
): StrictIntegerConstraint {
  if (unit === 'metri') {
    return {
      min: 1,
      max: METRIC_LIMITS.DISTANCE_METERS_MAX,
      allowEmpty: true,
      fieldLabel: `Distanza movimento ${index + 1}`,
      unitLabel: 'm'
    };
  }
  if (unit === 'calorie') {
    return {
      min: 1,
      max: METRIC_LIMITS.CALORIES_MAX,
      allowEmpty: true,
      fieldLabel: `Calorie movimento ${index + 1}`,
      unitLabel: 'kcal'
    };
  }
  if (unit === 'secondi') {
    return {
      min: 1,
      max: METRIC_LIMITS.ISOMETRIC_SECONDS_MAX,
      allowEmpty: true,
      fieldLabel: `Durata movimento ${index + 1}`,
      unitLabel: 's'
    };
  }
  return {
    min: 1,
    max: METRIC_LIMITS.REPS_OR_INTERVALS_MAX,
    allowEmpty: true,
    fieldLabel: `Ripetizioni movimento ${index + 1}`
  };
}

export function getMovementWeightConstraint(index: number): StrictDecimalConstraint {
  return {
    min: 0,
    max: METRIC_LIMITS.METCON_WEIGHT_KG_MAX,
    allowEmpty: true,
    fieldLabel: `Carico movimento ${index + 1}`,
    unitLabel: 'kg'
  };
}

export function getMovementFieldErrorKey(
  index: number,
  field: 'name' | 'primary' | 'weightKg'
): string {
  return `mov:${index}:${field}`;
}

function validateMovementNumericField(
  value: number | undefined,
  constraint: StrictIntegerConstraint | StrictDecimalConstraint,
  requireInteger: boolean
): string | null {
  if (value === undefined) return null;
  const suffix = formatUnitSuffix(constraint.unitLabel);
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return `${constraint.fieldLabel}: valore numerico non valido.`;
  }
  if (requireInteger && !Number.isInteger(value)) {
    return `${constraint.fieldLabel}: deve essere un numero intero.`;
  }
  if (value < constraint.min) {
    return `${constraint.fieldLabel}: deve essere almeno ${constraint.min}${suffix}.`;
  }
  if (value > constraint.max) {
    return `${constraint.fieldLabel}: il valore massimo consentito è ${constraint.max}${suffix}.`;
  }
  return null;
}

export interface ValidateMetconDraftOptions {
  /**
   * When true, skips upper-bound `METRIC_LIMITS` checks for `movement.repsNum` so
   * real benchmark/catalog WODs (e.g. Murph 300 Air Squats, Chad 1000 Step-Ups)
   * remain startable without false errors. Positivity, finiteness, integer rules,
   * and all active UI `externalFieldErrors` remain strictly enforced.
   */
  readonly allowCatalogRepCounts?: boolean;
}

function validateDraftMovement(
  movement: MetconMovementItem,
  index: number,
  errors: Record<string, string>,
  options?: ValidateMetconDraftOptions
): void {
  const nameErr = validateMetconMovementName(movement.name, index);
  if (nameErr) {
    errors[getMovementFieldErrorKey(index, 'name')] = nameErr;
  }

  const unit = movement.prescriptionUnit;
  if (unit === 'metri' || (unit === undefined && movement.distanceMeters !== undefined)) {
    const err = validateMovementNumericField(
      movement.distanceMeters,
      getMovementPrimaryConstraint('metri', index),
      true
    );
    if (err) errors[getMovementFieldErrorKey(index, 'primary')] = err;
  } else if (unit === 'calorie' || (unit === undefined && movement.caloriesKcal !== undefined)) {
    const err = validateMovementNumericField(
      movement.caloriesKcal,
      getMovementPrimaryConstraint('calorie', index),
      true
    );
    if (err) errors[getMovementFieldErrorKey(index, 'primary')] = err;
  } else if (unit === 'secondi' || (unit === undefined && movement.durationSec !== undefined)) {
    const err = validateMovementNumericField(
      movement.durationSec,
      getMovementPrimaryConstraint('secondi', index),
      true
    );
    if (err) errors[getMovementFieldErrorKey(index, 'primary')] = err;
  } else if (movement.repsNum !== undefined) {
    const constraint = getMovementPrimaryConstraint('ripetizioni', index);
    const err = validateMovementNumericField(
      movement.repsNum,
      options?.allowCatalogRepCounts
        ? { ...constraint, max: Number.MAX_SAFE_INTEGER }
        : constraint,
      true
    );
    if (err) errors[getMovementFieldErrorKey(index, 'primary')] = err;
  }

  if (movement.weightKg !== undefined) {
    const err = validateMovementNumericField(
      movement.weightKg,
      getMovementWeightConstraint(index),
      false
    );
    if (err) errors[getMovementFieldErrorKey(index, 'weightKg')] = err;
  }
}

/**
 * Validates structured fields on a `MetconResultLog` draft against existing domain limits.
 * Does NOT clamp or mutate the draft. Preserves read-only `interval` stations untouched.
 */
export function validateMetconDraftFields(
  draft: MetconResultLog | null,
  externalFieldErrors?: MetconFieldErrorMap,
  options?: ValidateMetconDraftOptions
): MetconFieldValidationSummary {
  const errors: Record<string, string> = {};

  if (draft) {
    const titleCheck = validateMetconTitle(draft.title);
    if (!titleCheck.ok) {
      errors.title = titleCheck.error;
    }

    if (draft.type === 'amrap' || draft.type === 'rounds_cap') {
      if (draft.timeCapSec !== undefined) {
        if (
          typeof draft.timeCapSec !== 'number' ||
          !Number.isFinite(draft.timeCapSec) ||
          draft.timeCapSec <= 0
        ) {
          errors.timeCapMin = `Durata: deve essere almeno 1 min (intervallo 1–${METRIC_LIMITS.METCON_TIME_CAP_MIN_MAX} min).`;
        } else if (draft.timeCapSec > METRIC_LIMITS.METCON_TIME_CAP_MIN_MAX * 60) {
          errors.timeCapMin = `Durata: il valore massimo consentito è ${METRIC_LIMITS.METCON_TIME_CAP_MIN_MAX} min.`;
        }
      }
      if (draft.type === 'rounds_cap' && draft.targetRounds !== undefined) {
        const err = validateMovementNumericField(
          draft.targetRounds,
          {
            min: 1,
            max: METRIC_LIMITS.METCON_ROUNDS_MAX,
            fieldLabel: 'Giri di riferimento'
          },
          true
        );
        if (err) errors.targetRounds = err;
      }
    } else if (draft.type === 'for_time') {
      if (draft.targetRounds !== undefined) {
        const err = validateMovementNumericField(
          draft.targetRounds,
          {
            min: 1,
            max: METRIC_LIMITS.METCON_ROUNDS_MAX,
            fieldLabel: 'Giri target'
          },
          true
        );
        if (err) errors.targetRounds = err;
      }
      if (draft.timeCapSec !== undefined) {
        if (
          typeof draft.timeCapSec !== 'number' ||
          !Number.isFinite(draft.timeCapSec) ||
          draft.timeCapSec <= 0
        ) {
          errors.timeCapMin = `Limite di tempo: deve essere almeno 1 min (intervallo 1–${METRIC_LIMITS.METCON_TIME_CAP_MIN_MAX} min).`;
        } else if (draft.timeCapSec > METRIC_LIMITS.METCON_TIME_CAP_MIN_MAX * 60) {
          errors.timeCapMin = `Limite di tempo: il valore massimo consentito è ${METRIC_LIMITS.METCON_TIME_CAP_MIN_MAX} min.`;
        }
      }
    } else if (draft.type === 'emom') {
      if (draft.targetRounds !== undefined) {
        const err = validateMovementNumericField(
          draft.targetRounds,
          {
            min: 1,
            max: METRIC_LIMITS.METCON_ROUNDS_MAX,
            fieldLabel:
              draft.emomMode === 'all_movements'
                ? 'Numero di intervalli'
                : 'Rotazioni complete'
          },
          true
        );
        if (err) errors.targetRounds = err;
      }
      if (
        draft.emomIntervalSec !== undefined &&
        (typeof draft.emomIntervalSec !== 'number' ||
          !Number.isFinite(draft.emomIntervalSec) ||
          draft.emomIntervalSec <= 0)
      ) {
        errors.emomIntervalSec = `Frazione intervallo EMOM non valida (valori supportati: ${EMOM_SUPPORTED_INTERVALS_SEC.join(', ')} s).`;
      }
    } else if (draft.type === 'tabata') {
      if (draft.targetRounds !== undefined) {
        const err = validateMovementNumericField(
          draft.targetRounds,
          {
            min: 1,
            max: METRIC_LIMITS.METCON_ROUNDS_MAX,
            fieldLabel: 'Round Tabata'
          },
          true
        );
        if (err) errors.tabataRounds = err;
      }
    }

    // Only enforce movement field editing rules on non-interval drafts (interval stations are read-only in the editor).
    if (draft.type !== 'interval' && Array.isArray(draft.movements)) {
      for (let i = 0; i < draft.movements.length; i += 1) {
        validateDraftMovement(draft.movements[i], i, errors, options);
      }
    }
  }

  // Merge active UI raw-input errors so invalid strings (e.g. "2.5", "9999", "0") always block apply/save.
  if (externalFieldErrors) {
    for (const [key, msg] of Object.entries(externalFieldErrors)) {
      if (typeof msg === 'string' && msg.trim().length > 0) {
        errors[key] = msg;
      }
    }
  }

  const keys = Object.keys(errors);
  return {
    ok: keys.length === 0,
    errors,
    firstError: keys.length > 0 ? errors[keys[0]] : null
  };
}
