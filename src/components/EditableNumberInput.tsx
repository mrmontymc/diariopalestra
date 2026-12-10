import React, { useState, useEffect } from 'react';

interface EditableNumberInputProps {
  value: number;
  onChange: (newValue: number) => void;
  min?: number;
  max?: number;
  allowDecimal?: boolean;
  allowEmptyZero?: boolean;
  fallbackValue?: number;
  placeholder?: string;
  className?: string;
  ariaLabel?: string;
  autoFocus?: boolean;
  selectOnFocus?: boolean;
  disabled?: boolean;
}

/**
 * Reliable numeric input that allows clearing, replacing, selecting all,
 * typing decimals with '.' or ',', and never snaps back while the user is editing.
 */
export const EditableNumberInput: React.FC<EditableNumberInputProps> = ({
  value,
  onChange,
  min = 0,
  max,
  allowDecimal = false,
  allowEmptyZero = false,
  fallbackValue,
  placeholder,
  className = '',
  ariaLabel,
  autoFocus = false,
  selectOnFocus = true,
  disabled = false
}) => {
  const [isFocused, setIsFocused] = useState(false);
  const [draft, setDraft] = useState<string>(() =>
    value === 0 && allowEmptyZero ? '' : String(value)
  );

  // Sync external value changes only while user isn't actively typing
  useEffect(() => {
    if (!isFocused) {
      setDraft(value === 0 && allowEmptyZero ? '' : String(value));
    }
  }, [value, isFocused, allowEmptyZero]);

  const clampValue = (num: number): number => {
    let next = num;
    if (min !== undefined && next < min) next = min;
    if (max !== undefined && next > max) next = max;
    if (allowDecimal) {
      next = Math.round(next * 100) / 100;
    } else {
      next = Math.round(next);
    }
    return next;
  };

  const handleFocus = (e: React.FocusEvent<HTMLInputElement>) => {
    setIsFocused(true);
    setDraft(value === 0 && allowEmptyZero ? '' : String(value));
    if (selectOnFocus) {
      const target = e.currentTarget;
      requestAnimationFrame(() => {
        try {
          target.select();
        } catch {
          // Ignore selection errors on unsupported browsers
        }
      });
    }
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value.replace(',', '.');

    // Allow clearing field or typing partial decimal like "12."
    const allowMinus = (min === undefined || min < 0) && raw === '-';
    if (
      raw === '' ||
      allowMinus ||
      (allowDecimal && /^\d*\.?\d*$/.test(raw)) ||
      (!allowDecimal && /^\d*$/.test(raw))
    ) {
      setDraft(raw);

      if (raw === '') {
        if (allowEmptyZero) {
          onChange(0);
        }
        return;
      }

      const parsed = allowDecimal ? parseFloat(raw) : parseInt(raw, 10);
      if (!isNaN(parsed)) {
        // Emit live updates without forcing aggressive min clamp mid-typing (e.g. typing "120" when min=30 starts with "1")
        const upperBounded = max !== undefined && parsed > max ? max : parsed;
        onChange(allowDecimal ? Math.round(upperBounded * 100) / 100 : Math.round(upperBounded));
      }
    }
  };

  const handleBlur = () => {
    setIsFocused(false);
    const cleaned = draft.replace(',', '.').trim();
    const parsed = allowDecimal ? parseFloat(cleaned) : parseInt(cleaned, 10);

    if (cleaned === '' || isNaN(parsed)) {
      const fb = fallbackValue !== undefined ? fallbackValue : min ?? 0;
      const clampedFb = clampValue(fb);
      onChange(clampedFb);
      setDraft(clampedFb === 0 && allowEmptyZero ? '' : String(clampedFb));
      return;
    }

    const finalVal = clampValue(parsed);
    onChange(finalVal);
    setDraft(finalVal === 0 && allowEmptyZero ? '' : String(finalVal));
  };

  return (
    <input
      type="text"
      inputMode={allowDecimal ? 'decimal' : 'numeric'}
      value={draft}
      onFocus={handleFocus}
      onChange={handleChange}
      onBlur={handleBlur}
      placeholder={placeholder}
      aria-label={ariaLabel}
      autoFocus={autoFocus}
      disabled={disabled}
      className={className}
    />
  );
};
