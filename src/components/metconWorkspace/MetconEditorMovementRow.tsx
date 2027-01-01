import React, { useId } from 'react';
import { AlertTriangle, ArrowDown, ArrowUp, Trash2 } from 'lucide-react';
import type {
  ExerciseVariant,
  MetconMovementItem,
  MetconPrescriptionUnit
} from '../../types/workout';
import { isVariantArchived } from '../../utils/exerciseSemantics';
import {
  getMovementFieldErrorKey,
  getMovementPrimaryConstraint,
  getMovementWeightConstraint,
  validateMetconMovementName
} from '../../utils/metconInputValidation';
import { StrictNumericInput } from './StrictNumericInput';
import {
  PRESCRIPTION_UNIT_OPTIONS,
  getMovementCoherenceWarning,
  inferMovementPrescriptionUnit,
  parsePrescribedValueForUnit
} from './metconEditorUtils';

export interface MetconEditorMovementRowProps {
  movement: MetconMovementItem;
  index: number;
  totalCount: number;
  variants: readonly ExerciseVariant[];
  readOnly?: boolean;
  onUpdate: (index: number, patch: Partial<MetconMovementItem>) => void;
  onFieldErrorChange?: (fieldKey: string, error: string | null) => void;
  onMoveUp: (index: number) => void;
  onMoveDown: (index: number) => void;
  onRemove: (index: number) => void;
}

export const MetconEditorMovementRow: React.FC<MetconEditorMovementRowProps> = ({
  movement,
  index,
  totalCount,
  variants,
  readOnly = false,
  onUpdate,
  onFieldErrorChange,
  onMoveUp,
  onMoveDown,
  onRemove
}) => {
  const nameId = useId();
  const nameErrorId = useId();
  const unitId = useId();
  const repsOrDistId = useId();
  const noteId = useId();

  const linkedVariant = movement.variantId
    ? variants.find(v => v.id === movement.variantId)
    : undefined;
  const isArchived = Boolean(linkedVariant && isVariantArchived(linkedVariant));
  const isMissingFromCatalog = Boolean(movement.variantId && !linkedVariant);

  const unit = inferMovementPrescriptionUnit(movement);
  const coherenceWarning = getMovementCoherenceWarning(movement, variants);
  const nameError = !readOnly ? validateMetconMovementName(movement.name, index) : null;

  const primaryNumericValue: number | undefined = (() => {
    if (unit === 'metri') {
      return movement.distanceMeters ?? parsePrescribedValueForUnit(movement.repsOrDist, 'metri') ?? undefined;
    }
    if (unit === 'calorie') {
      return movement.caloriesKcal ?? parsePrescribedValueForUnit(movement.repsOrDist, 'calorie') ?? undefined;
    }
    if (unit === 'secondi') {
      return movement.durationSec ?? parsePrescribedValueForUnit(movement.repsOrDist, 'secondi') ?? undefined;
    }
    return movement.repsNum ?? parsePrescribedValueForUnit(movement.repsOrDist, 'ripetizioni') ?? undefined;
  })();

  const primaryConstraint = getMovementPrimaryConstraint(unit, index);
  const weightConstraint = getMovementWeightConstraint(index);

  const primaryNumericConfig = (() => {
    if (unit === 'metri') {
      return {
        label: 'Distanza (m)',
        placeholder: 'Es. 400',
        ariaLabel: `Distanza movimento ${index + 1} in metri`,
        testId: `workspace-editor-mov-${index}-distance`,
        hintText: `1–${primaryConstraint.max} m`
      };
    }
    if (unit === 'calorie') {
      return {
        label: 'Calorie (kcal)',
        placeholder: 'Es. 15',
        ariaLabel: `Calorie movimento ${index + 1}`,
        testId: `workspace-editor-mov-${index}-calories`,
        hintText: `1–${primaryConstraint.max} kcal`
      };
    }
    if (unit === 'secondi') {
      return {
        label: 'Durata (s)',
        placeholder: 'Es. 30',
        ariaLabel: `Durata movimento ${index + 1} in secondi`,
        testId: `workspace-editor-mov-${index}-duration`,
        hintText: `1–${primaryConstraint.max} s`
      };
    }
    return {
      label: 'Ripetizioni',
      placeholder: 'Es. 10',
      ariaLabel: `Ripetizioni movimento ${index + 1}`,
      testId: `workspace-editor-mov-${index}-reps`,
      hintText: `1–${primaryConstraint.max}`
    };
  })();

  const handlePrimaryNumberChange = (val: number | undefined) => {
    const normalized = val !== undefined && val > 0 ? val : undefined;
    const current = primaryNumericValue !== undefined && primaryNumericValue > 0 ? primaryNumericValue : undefined;
    if (normalized === current) return;
    if (unit === 'metri') {
      onUpdate(index, { distanceMeters: normalized });
      return;
    }
    if (unit === 'calorie') {
      onUpdate(index, { caloriesKcal: normalized });
      return;
    }
    if (unit === 'secondi') {
      onUpdate(index, { durationSec: normalized });
      return;
    }
    onUpdate(index, { repsNum: normalized });
  };

  const isPrescriptionEmpty = !movement.repsOrDist.trim() && primaryNumericValue === undefined;
  const primaryFieldKey = getMovementFieldErrorKey(index, 'primary');
  const weightFieldKey = getMovementFieldErrorKey(index, 'weightKg');

  return (
    <div
      data-testid={`workspace-editor-movement-${index}`}
      className="p-3.5 bg-zinc-900 border border-zinc-800 rounded-2xl space-y-2.5"
    >
      {/* Top bar: index, name, badges, reorder & remove */}
      <div className="flex items-start gap-2">
        <span
          className="mt-2 w-6 h-6 rounded-lg bg-orange-500/15 text-orange-400 font-bold text-[11px] flex items-center justify-center shrink-0 tabular-nums"
          aria-hidden="true"
        >
          {index + 1}
        </span>

        <div className="flex-1 min-w-0 space-y-1">
          <div className="flex items-center gap-1.5 flex-wrap">
            <label htmlFor={nameId} className="sr-only">
              Nome movimento {index + 1}
            </label>
            <input
              id={nameId}
              type="text"
              value={movement.name}
              disabled={readOnly}
              aria-invalid={nameError !== null}
              aria-describedby={nameError ? nameErrorId : undefined}
              aria-required={true}
              onFocus={e => e.currentTarget.select()}
              onChange={e => onUpdate(index, { name: e.target.value })}
              data-testid={`workspace-editor-mov-${index}-name`}
              placeholder="Nome esercizio (obbligatorio)"
              className={`flex-1 min-w-[140px] min-h-[44px] bg-zinc-950 border rounded-xl px-3 py-2 text-xs font-semibold text-white disabled:opacity-60 disabled:cursor-not-allowed focus:outline-none ${
                nameError
                  ? 'border-red-500 focus:border-red-400 ring-1 ring-red-500/40'
                  : 'border-zinc-700/80 focus:border-orange-500'
              }`}
            />
            {isArchived && (
              <span
                data-testid={`workspace-editor-mov-${index}-archived-badge`}
                className="px-2 py-1 rounded-lg bg-amber-500/15 border border-amber-500/35 text-[10px] font-semibold text-amber-300 shrink-0"
              >
                Archiviato
              </span>
            )}
            {isMissingFromCatalog && (
              <span
                data-testid={`workspace-editor-mov-${index}-outside-badge`}
                className="px-2 py-1 rounded-lg bg-zinc-800 border border-zinc-600/70 text-[10px] font-semibold text-zinc-300 shrink-0"
              >
                Fuori catalogo
              </span>
            )}
          </div>
          {nameError && (
            <p
              id={nameErrorId}
              role="alert"
              data-testid={`workspace-editor-mov-${index}-name-error`}
              className="text-[11px] text-red-300 leading-snug"
            >
              {nameError}
            </p>
          )}
        </div>

        {!readOnly && (
          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              onClick={() => onMoveUp(index)}
              disabled={index === 0}
              aria-label={`Sposta su movimento ${index + 1}`}
              title="Sposta su"
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-zinc-400 hover:text-white hover:bg-zinc-800 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
            >
              <ArrowUp className="w-4 h-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => onMoveDown(index)}
              disabled={index === totalCount - 1}
              aria-label={`Sposta giù movimento ${index + 1}`}
              title="Sposta giù"
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-zinc-400 hover:text-white hover:bg-zinc-800 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
            >
              <ArrowDown className="w-4 h-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => onRemove(index)}
              aria-label={`Rimuovi movimento ${index + 1}`}
              title="Rimuovi"
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-zinc-400 hover:text-red-400 hover:bg-zinc-800 transition-colors"
            >
              <Trash2 className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>

      {/* Unit + separated numeric prescription + weight */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:pl-8 items-start">
        <div>
          <label
            htmlFor={unitId}
            className="block text-[10px] font-semibold text-zinc-400 mb-1"
          >
            Unità
          </label>
          <select
            id={unitId}
            value={unit}
            disabled={readOnly}
            aria-label={`Unità movimento ${index + 1}`}
            data-testid={`workspace-editor-mov-${index}-unit`}
            onChange={e =>
              onUpdate(index, {
                prescriptionUnit: e.target.value as MetconPrescriptionUnit
              })
            }
            className="w-full min-h-[44px] bg-zinc-950 border border-zinc-700/80 rounded-xl px-2.5 py-2 text-xs text-white disabled:opacity-60 disabled:cursor-not-allowed focus:outline-none focus:border-orange-500"
          >
            {PRESCRIPTION_UNIT_OPTIONS.map(opt => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[10px] font-semibold text-zinc-400 mb-1">
            {primaryNumericConfig.label}
          </label>
          <div data-testid={primaryNumericConfig.testId}>
            <StrictNumericInput
              key={`${index}-${unit}`}
              min={primaryConstraint.min}
              max={primaryConstraint.max}
              allowEmpty={true}
              disabled={readOnly}
              fieldLabel={primaryConstraint.fieldLabel}
              unitLabel={primaryConstraint.unitLabel}
              placeholder={primaryNumericConfig.placeholder}
              hintText={primaryNumericConfig.hintText}
              value={primaryNumericValue}
              onValidChange={handlePrimaryNumberChange}
              onErrorChange={err => onFieldErrorChange?.(primaryFieldKey, err)}
              ariaLabel={primaryNumericConfig.ariaLabel}
              errorTestId={`workspace-editor-mov-${index}-primary-error`}
              className="w-full min-h-[44px] bg-zinc-950 border border-zinc-700/80 rounded-xl px-2.5 py-2 text-xs font-mono font-semibold text-white text-center tabular-nums disabled:opacity-60 disabled:cursor-not-allowed focus:outline-none focus:border-orange-500"
            />
          </div>
        </div>

        <div>
          <label className="block text-[10px] font-semibold text-zinc-400 mb-1">
            Carico (kg)
          </label>
          <StrictNumericInput
            min={weightConstraint.min}
            max={weightConstraint.max}
            allowDecimal={true}
            allowEmpty={true}
            disabled={readOnly}
            fieldLabel={weightConstraint.fieldLabel}
            unitLabel={weightConstraint.unitLabel}
            placeholder="—"
            hintText={`0–${weightConstraint.max} kg`}
            value={movement.weightKg}
            onValidChange={val =>
              onUpdate(index, { weightKg: val !== undefined && val > 0 ? val : undefined })
            }
            onErrorChange={err => onFieldErrorChange?.(weightFieldKey, err)}
            ariaLabel={`Carico movimento ${index + 1}`}
            errorTestId={`workspace-editor-mov-${index}-weight-error`}
            className="w-full min-h-[44px] bg-zinc-950 border border-zinc-700/80 rounded-xl px-2.5 py-2 text-xs font-mono font-semibold text-white text-center tabular-nums disabled:opacity-60 disabled:cursor-not-allowed focus:outline-none focus:border-orange-500"
          />
        </div>

        <div>
          <label
            htmlFor={repsOrDistId}
            className="block text-[10px] font-semibold text-zinc-400 mb-1"
          >
            Testo target
          </label>
          <input
            id={repsOrDistId}
            type="text"
            value={movement.repsOrDist}
            disabled={readOnly}
            onFocus={e => e.currentTarget.select()}
            onChange={e => onUpdate(index, { repsOrDist: e.target.value })}
            aria-label={`Testo target movimento ${index + 1}`}
            data-testid={`workspace-editor-mov-${index}-target`}
            placeholder={
              unit === 'secondi' ? 'Es. 30 s' : unit === 'metri' ? 'Es. 400 m' : 'Es. 10 rip'
            }
            className="w-full min-h-[44px] bg-zinc-950 border border-zinc-700/80 rounded-xl px-2.5 py-2 text-xs font-semibold text-orange-300 disabled:opacity-60 disabled:cursor-not-allowed focus:outline-none focus:border-orange-500"
          />
        </div>
      </div>

      {isPrescriptionEmpty && !readOnly && (
        <p
          data-testid={`workspace-editor-mov-${index}-empty-hint`}
          className="sm:pl-8 text-[11px] text-zinc-400 italic"
        >
          Da definire: inserisci un valore numerico o un testo target.
        </p>
      )}

      {/* Optional note */}
      <div className="sm:pl-8">
        <label htmlFor={noteId} className="sr-only">
          Nota movimento {index + 1}
        </label>
        <input
          id={noteId}
          type="text"
          value={movement.note ?? ''}
          disabled={readOnly}
          onChange={e => onUpdate(index, { note: e.target.value })}
          placeholder="Nota tecnica opzionale (es. ritmo, standard, variante scalata)"
          aria-label={`Nota movimento ${index + 1}`}
          className="w-full min-h-[44px] bg-zinc-950/70 border border-zinc-800 rounded-xl px-3 py-2 text-[11px] text-zinc-200 placeholder:text-zinc-500 disabled:opacity-60 disabled:cursor-not-allowed focus:outline-none focus:border-orange-500"
        />
      </div>

      {coherenceWarning && (
        <div
          role="alert"
          data-testid={`workspace-editor-mov-${index}-warning`}
          className="sm:ml-8 p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/35 flex items-start gap-2 text-[11px] text-amber-200 leading-snug"
        >
          <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{coherenceWarning}</span>
        </div>
      )}
    </div>
  );
};
