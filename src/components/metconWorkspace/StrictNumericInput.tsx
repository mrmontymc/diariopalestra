import React, { useEffect, useId, useRef, useState } from 'react';
import {
  parseStrictDecimalInput,
  parseStrictIntegerInput
} from '../../utils/metconInputValidation';

export interface StrictNumericInputProps {
  /** Last valid persisted numeric value (or `undefined` when empty/optional). */
  value: number | undefined;
  /** Invoked ONLY when the typed string passes strict parsing and bounds validation. */
  onValidChange: (nextValue: number | undefined) => void;
  /** Invoked whenever the field's validation error transitions (or clears with `null`). */
  onErrorChange?: (error: string | null) => void;
  min: number;
  max: number;
  allowDecimal?: boolean;
  allowEmpty?: boolean;
  fieldLabel: string;
  unitLabel?: string;
  placeholder?: string;
  ariaLabel: string;
  className?: string;
  errorClassName?: string;
  hintText?: string;
  testId?: string;
  errorTestId?: string;
  disabled?: boolean;
}

function formatNumericValue(value: number | undefined): string {
  if (value === undefined || !Number.isFinite(value)) return '';
  return String(value);
}

/**
 * Strict text-backed numeric input for Metcon configuration.
 *
 * Guarantees:
 * - Preserves the exact raw string typed by the user (`"2.5"`, `"2,5"`, `"0"`, `"-1"`, `"9999"`, `"abc"`).
 * - Never drops decimal separators (`"2.5"` never becomes `"25"`).
 * - Never silently clamps out-of-range values to `min`/`max`.
 * - Never overwrites the last valid draft value while invalid text is present.
 * - Shows an accessible inline error (`role="alert"`, `aria-invalid`) until corrected.
 */
export const StrictNumericInput: React.FC<StrictNumericInputProps> = ({
  value,
  onValidChange,
  onErrorChange,
  min,
  max,
  allowDecimal = false,
  allowEmpty = false,
  fieldLabel,
  unitLabel,
  placeholder,
  ariaLabel,
  className = '',
  errorClassName = '',
  hintText,
  testId,
  errorTestId,
  disabled = false
}) => {
  const generatedErrorId = useId();
  const generatedHintId = useId();
  const onErrorChangeRef = useRef(onErrorChange);
  onErrorChangeRef.current = onErrorChange;

  const [isFocused, setIsFocused] = useState(false);
  const [rawValue, setRawValue] = useState<string>(() => formatNumericValue(value));
  const [error, setError] = useState<string | null>(null);

  // Sync external valid value changes only when the user isn't actively editing
  // and there is no active invalid draft waiting to be corrected.
  useEffect(() => {
    if (!isFocused && error === null) {
      setRawValue(formatNumericValue(value));
    }
  }, [value, isFocused, error]);

  // Clear stale error on unmount so removed rows / switched protocols never leak errors.
  useEffect(() => {
    return () => {
      onErrorChangeRef.current?.(null);
    };
  }, []);

  const parseRaw = (raw: string) =>
    allowDecimal
      ? parseStrictDecimalInput(raw, { min, max, allowEmpty, fieldLabel, unitLabel })
      : parseStrictIntegerInput(raw, { min, max, allowEmpty, fieldLabel, unitLabel });

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const nextRaw = e.target.value;
    setRawValue(nextRaw);

    const parsed = parseRaw(nextRaw);
    if (!parsed.ok) {
      setError(parsed.error);
      onErrorChange?.(parsed.error);
      return;
    }

    setError(null);
    onErrorChange?.(null);
    onValidChange(parsed.value);
  };

  const handleBlur = () => {
    setIsFocused(false);
    // Keep invalid raw text visible so the user can see and fix it — never snap back or clamp!
    const parsed = parseRaw(rawValue);
    if (!parsed.ok) {
      setError(parsed.error);
      onErrorChange?.(parsed.error);
      return;
    }
    setError(null);
    onErrorChange?.(null);
    setRawValue(formatNumericValue(parsed.value));
  };

  const describedBy = error
    ? generatedErrorId
    : hintText
      ? generatedHintId
      : undefined;

  return (
    <div className="space-y-1">
      <input
        type="text"
        inputMode={allowDecimal ? 'decimal' : 'numeric'}
        value={rawValue}
        disabled={disabled}
        placeholder={placeholder}
        aria-label={ariaLabel}
        aria-invalid={error !== null}
        aria-describedby={describedBy}
        data-testid={testId}
        onFocus={() => setIsFocused(true)}
        onChange={handleChange}
        onBlur={handleBlur}
        className={`${className} ${
          error ? 'border-red-500 focus:border-red-400 ring-1 ring-red-500/40' : ''
        }`}
      />
      {error ? (
        <p
          id={generatedErrorId}
          role="alert"
          data-testid={errorTestId}
          className={`text-[10px] leading-snug text-red-300 ${errorClassName}`}
        >
          {error}
        </p>
      ) : hintText ? (
        <p
          id={generatedHintId}
          className="text-[10px] leading-snug text-zinc-500 tabular-nums"
        >
          {hintText}
        </p>
      ) : null}
    </div>
  );
};
