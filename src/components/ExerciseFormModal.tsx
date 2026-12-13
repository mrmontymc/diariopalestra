import React, { useEffect, useId, useMemo, useState } from 'react';
import { Lock, AlertTriangle } from 'lucide-react';
import {
  EquipmentType,
  ExerciseCategory,
  ExerciseVariant,
  MuscleGroup
} from '../types/workout';
import { MUSCLE_GROUPS, ORDERED_MUSCLE_GROUPS } from '../utils/muscleGroups';
import {
  buildProgressionRuleForUnit,
  getSuggestedProgressionStepForForm,
  inferDefaultUnitForVariantForm,
  isBuiltInVariantId,
  resolvePositiveStepForPreset,
  VARIANT_CATEGORY_DEFAULTS,
  VARIANT_PROGRESSION_PRESETS
} from '../utils/exerciseSemantics';
import {
  clampNumericValue,
  getVariantStepInputConstraints
} from '../utils/numericInputRules';
import { EditableNumberInput } from './EditableNumberInput';
import { ModalCloseButton, ModalShell } from './ui/ModalShell';

export type ExerciseFormPayload = Omit<ExerciseVariant, 'id' | 'isArchived' | 'archivedAt'>;

export interface ExerciseFormModalProps {
  isOpen: boolean;
  mode: 'create' | 'edit';
  initialVariant?: ExerciseVariant;
  prefillName?: string;
  defaultPattern?: string;
  defaultCategory?: ExerciseCategory;
  defaultMuscleGroup?: MuscleGroup;
  defaultEquipment?: EquipmentType;
  hasRecordedHistory?: boolean;
  existingNames?: string[];
  submitLabel?: string;
  title?: string;
  subtitle?: string;
  onClose: () => void;
  onSubmit: (payload: ExerciseFormPayload) => void;
}

const EQUIPMENT_OPTIONS: { value: EquipmentType; label: string }[] = [
  { value: 'bilanciere', label: 'Bilanciere' },
  { value: 'manubri', label: 'Manubri' },
  { value: 'kettlebell', label: 'Kettlebell' },
  { value: 'sbarra', label: 'Sbarra' },
  { value: 'corpo libero', label: 'Corpo libero' },
  { value: 'cavi', label: 'Cavi / Lat Machine' },
  { value: 'panca', label: 'Panca' },
  { value: 'vogatore', label: 'Vogatore' },
  { value: 'air_bike', label: 'Air Bike' },
  { value: 'skierg', label: 'SkiErg' },
  { value: 'tapis_roulant', label: 'Tapis roulant' },
  { value: 'med_ball', label: 'Med Ball' },
  { value: 'box_plyo', label: 'Box plyo' }
];

const CATEGORY_OPTIONS: { value: ExerciseCategory; label: string }[] = [
  { value: 'fondamentale', label: 'Fondamentale' },
  { value: 'metabolico', label: 'Metabolico' },
  { value: 'accessorio', label: 'Accessorio' },
  { value: 'braccia', label: 'Braccia' },
  { value: 'core', label: 'Core' },
  { value: 'funzionale', label: 'Funzionale' },
  { value: 'cardio', label: 'Cardio' }
];

const UNIT_OPTIONS: { value: ExerciseVariant['defaultUnit']; label: string }[] = [
  { value: 'kg', label: 'Chilogrammi totali (kg)' },
  { value: 'kg_lato', label: 'Carico per lato (kg/lato)' },
  { value: 'ripetizioni', label: 'Ripetizioni / Corpo libero' },
  { value: 'secondi', label: 'Durata isometrica (sec)' },
  { value: 'metri', label: 'Distanza (metri)' },
  { value: 'calorie', label: 'Calorie (cal)' }
];

function getStepLabelForUnit(unit: ExerciseVariant['defaultUnit']): string {
  switch (unit) {
    case 'metri':
      return 'Step incremento (+ m)';
    case 'calorie':
      return 'Step incremento (+ cal)';
    case 'secondi':
      return 'Step incremento (+ sec)';
    case 'ripetizioni':
      return 'Step incremento (+ rip)';
    case 'kg_lato':
      return 'Step incremento (+ kg/lato)';
    case 'kg':
    default:
      return 'Step incremento (+ kg)';
  }
}

export const ExerciseFormModal: React.FC<ExerciseFormModalProps> = ({
  isOpen,
  mode,
  initialVariant,
  prefillName = '',
  defaultPattern = 'custom',
  defaultCategory,
  defaultMuscleGroup,
  defaultEquipment,
  hasRecordedHistory,
  existingNames = [],
  submitLabel,
  title,
  subtitle,
  onClose,
  onSubmit
}) => {
  const titleId = useId();
  const subtitleId = useId();
  const nameId = useId();
  const muscleId = useId();
  const equipmentId = useId();
  const categoryId = useId();
  const unitId = useId();
  const ruleId = useId();
  const notesId = useId();

  const [name, setName] = useState('');
  const [muscleGroup, setMuscleGroup] = useState<MuscleGroup>('gambe');
  const [muscleManuallyEdited, setMuscleManuallyEdited] = useState(false);
  const [equipment, setEquipment] = useState<EquipmentType>('bilanciere');
  const [equipmentManuallyEdited, setEquipmentManuallyEdited] = useState(false);
  const [category, setCategory] = useState<ExerciseCategory>('fondamentale');
  const [defaultUnit, setDefaultUnit] = useState<ExerciseVariant['defaultUnit']>('kg');
  const [unitManuallyEdited, setUnitManuallyEdited] = useState(false);
  const [suggestedStep, setSuggestedStep] = useState<number>(2.5);
  const [progressionRule, setProgressionRule] = useState('');
  const [ruleManuallyEdited, setRuleManuallyEdited] = useState(false);
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const isBuiltInTarget =
    mode === 'edit' && Boolean(initialVariant && isBuiltInVariantId(initialVariant.id));
  const isMissingEditTarget = mode === 'edit' && !initialVariant;
  const isEditBlocked = isBuiltInTarget || isMissingEditTarget;
  const isHistoryLocked = mode === 'edit' && hasRecordedHistory !== false;

  useEffect(() => {
    if (!isOpen) return;
    setFormError(null);

    if (mode === 'edit' && initialVariant) {
      const editCat = initialVariant.category || 'accessorio';
      const editCatDefaults = VARIANT_CATEGORY_DEFAULTS[editCat];
      const editEquipment = initialVariant.equipment || 'bilanciere';
      const editMuscle = initialVariant.muscleGroup || 'full';
      const editName = initialVariant.name || '';
      const unitToUse = initialVariant.defaultUnit || 'kg';
      const expectedInferredUnit = inferDefaultUnitForVariantForm({
        equipment: editEquipment,
        category: editCat,
        name: editName
      });
      const stepConstraints = getVariantStepInputConstraints(unitToUse, false);
      const fallbackStep = getSuggestedProgressionStepForForm({
        equipment: editEquipment,
        category: editCat,
        defaultUnit: unitToUse,
        name: editName
      });
      const initialStep =
        typeof initialVariant.suggestedStepKg === 'number' &&
        Number.isFinite(initialVariant.suggestedStepKg) &&
        initialVariant.suggestedStepKg > 0
          ? clampNumericValue(initialVariant.suggestedStepKg, stepConstraints)
          : fallbackStep;

      setName(editName);
      setMuscleGroup(editMuscle);
      setMuscleManuallyEdited(editMuscle !== editCatDefaults.muscle);
      setEquipment(editEquipment);
      setEquipmentManuallyEdited(editEquipment !== editCatDefaults.equipment);
      setCategory(editCat);
      setDefaultUnit(unitToUse);
      setUnitManuallyEdited(unitToUse !== expectedInferredUnit);
      setSuggestedStep(initialStep);
      setProgressionRule(
        initialVariant.progressionRule?.trim() ||
          buildProgressionRuleForUnit({
            defaultUnit: unitToUse,
            stepValue: initialStep,
            equipment: editEquipment
          })
      );
      setRuleManuallyEdited(Boolean(initialVariant.progressionRule?.trim()));
      setNotes(initialVariant.notes || '');
      return;
    }

    const cat: ExerciseCategory = defaultCategory ?? 'fondamentale';
    const catDefaults = VARIANT_CATEGORY_DEFAULTS[cat];
    const eq: EquipmentType = defaultEquipment ?? catDefaults.equipment ?? 'bilanciere';
    const mg: MuscleGroup = defaultMuscleGroup ?? catDefaults.muscle ?? 'gambe';
    const initialName = prefillName.trim();
    const inferredUnit = inferDefaultUnitForVariantForm({
      equipment: eq,
      category: cat,
      name: initialName
    });
    const inferredStep = getSuggestedProgressionStepForForm({
      equipment: eq,
      category: cat,
      defaultUnit: inferredUnit,
      name: initialName
    });

    setName(initialName);
    setCategory(cat);
    setEquipment(eq);
    setEquipmentManuallyEdited(
      Boolean(defaultEquipment && defaultEquipment !== catDefaults.equipment)
    );
    setMuscleGroup(mg);
    setMuscleManuallyEdited(
      Boolean(defaultMuscleGroup && defaultMuscleGroup !== catDefaults.muscle)
    );
    setDefaultUnit(inferredUnit);
    setUnitManuallyEdited(false);
    setSuggestedStep(inferredStep);
    setProgressionRule(
      buildProgressionRuleForUnit({
        defaultUnit: inferredUnit,
        stepValue: inferredStep,
        equipment: eq
      })
    );
    setRuleManuallyEdited(false);
    setNotes('');
  }, [
    isOpen,
    mode,
    initialVariant,
    prefillName,
    defaultCategory,
    defaultEquipment,
    defaultMuscleGroup
  ]);

  const stepConstraints = useMemo(
    () => getVariantStepInputConstraints(defaultUnit, false),
    [defaultUnit]
  );

  const stepFallbackValue = useMemo(
    () =>
      getSuggestedProgressionStepForForm({
        equipment,
        category,
        defaultUnit,
        name
      }),
    [equipment, category, defaultUnit, name]
  );

  const duplicateNameWarning = useMemo(() => {
    const trimmed = name.trim().toLowerCase();
    if (!trimmed) return false;
    if (mode === 'edit' && initialVariant?.name.trim().toLowerCase() === trimmed) {
      return false;
    }
    return existingNames.some(existing => existing.trim().toLowerCase() === trimmed);
  }, [name, mode, initialVariant, existingNames]);

  const syncInferredUnitAndStep = (
    nextName: string,
    nextEquipment: EquipmentType,
    nextCategory: ExerciseCategory,
    overrideUnit?: ExerciseVariant['defaultUnit'],
    keepManualRule = ruleManuallyEdited
  ) => {
    const unitToUse =
      overrideUnit ??
      (unitManuallyEdited
        ? defaultUnit
        : inferDefaultUnitForVariantForm({
            equipment: nextEquipment,
            category: nextCategory,
            name: nextName
          }));
    const nextStep = getSuggestedProgressionStepForForm({
      equipment: nextEquipment,
      category: nextCategory,
      defaultUnit: unitToUse,
      name: nextName
    });
    setDefaultUnit(unitToUse);
    setSuggestedStep(nextStep);
    if (!keepManualRule) {
      setProgressionRule(
        buildProgressionRuleForUnit({
          defaultUnit: unitToUse,
          stepValue: nextStep,
          equipment: nextEquipment
        })
      );
    }
  };

  const handleApplyPreset = (presetId: string) => {
    const preset = VARIANT_PROGRESSION_PRESETS.find(item => item.id === presetId);
    if (!preset) return;
    const rawStep = resolvePositiveStepForPreset({
      preset,
      defaultUnit,
      equipment,
      category,
      name
    });
    const clampedStep = clampNumericValue(rawStep, stepConstraints);
    setSuggestedStep(clampedStep > 0 ? clampedStep : stepFallbackValue);
    setProgressionRule(preset.rule);
    setRuleManuallyEdited(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isEditBlocked) return;

    const trimmedName = name.trim();
    if (!trimmedName) {
      setFormError("Inserisci il nome dell'esercizio.");
      return;
    }

    const clampedStep = clampNumericValue(
      Number.isFinite(suggestedStep) && suggestedStep > 0 ? suggestedStep : stepFallbackValue,
      stepConstraints
    );
    const finalStep = clampedStep > 0 ? clampedStep : stepFallbackValue;

    const cleanRule =
      progressionRule.trim() ||
      buildProgressionRuleForUnit({
        defaultUnit,
        stepValue: finalStep,
        equipment
      });

    if (mode === 'edit' && initialVariant) {
      const locked = isHistoryLocked;
      onSubmit({
        name: locked ? initialVariant.name : trimmedName,
        parentPattern: initialVariant.parentPattern || defaultPattern,
        category: locked ? initialVariant.category : category,
        muscleGroup: locked ? initialVariant.muscleGroup : muscleGroup,
        equipment: locked ? initialVariant.equipment : equipment,
        defaultUnit: locked ? initialVariant.defaultUnit : defaultUnit,
        progressionRule: cleanRule,
        suggestedStepKg: finalStep,
        isDefaultInPdf: initialVariant.isDefaultInPdf,
        notes: notes.trim()
      });
      return;
    }

    onSubmit({
      name: trimmedName,
      parentPattern: defaultPattern || 'custom',
      category,
      muscleGroup,
      equipment,
      defaultUnit,
      progressionRule: cleanRule,
      suggestedStepKg: finalStep,
      isDefaultInPdf: false,
      notes: notes.trim()
    });
  };

  const resolvedTitle =
    title ||
    (mode === 'edit' ? 'Modifica Esercizio Personalizzato' : 'Nuovo Esercizio Personalizzato');
  const resolvedSubtitle =
    subtitle ||
    (mode === 'edit'
      ? 'Aggiorna le indicazioni tecniche o di progressione'
      : 'Aggiungi una variante riutilizzabile nel catalogo');
  const resolvedSubmitLabel =
    submitLabel || (mode === 'edit' ? 'Salva modifiche' : 'Salva esercizio');

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={onClose}
      role="dialog"
      ariaLabelledBy={titleId}
      ariaDescribedBy={subtitleId}
      size="lg"
      placement="bottom-sm-center"
      panelClassName="bg-zinc-900 border-t sm:border border-zinc-800 rounded-t-3xl sm:rounded-3xl max-h-[92dvh] flex flex-col overflow-hidden shadow-2xl sheet-panel-enter"
    >
      <div
        aria-hidden="true"
        className="sm:hidden w-10 h-1 bg-zinc-700 rounded-full mx-auto mt-2.5 shrink-0"
      />

      <div className="px-5 pt-3.5 pb-3 border-b border-zinc-800/80 flex items-center justify-between gap-3 shrink-0">
        <div className="min-w-0">
          <p id={subtitleId} className="text-[10px] uppercase tracking-wider font-black text-emerald-400 truncate">
            {resolvedSubtitle}
          </p>
          <h2 id={titleId} className="text-base font-bold text-white truncate">
            {resolvedTitle}
          </h2>
        </div>
        <ModalCloseButton onClick={onClose} ariaLabel="Chiudi modulo esercizio" />
      </div>

      <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto overscroll-contain p-5 space-y-4">
        {isEditBlocked ? (
          <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200 flex items-start gap-2.5">
            <Lock className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <div>
              {isBuiltInTarget
                ? 'Le varianti predefinite del catalogo non possono essere modificate.'
                : 'Esercizio non trovato per la modifica.'}
            </div>
          </div>
        ) : (
          <>
            {isHistoryLocked && (
              <div className="p-3 rounded-2xl bg-sky-500/10 border border-sky-500/30 text-xs text-sky-200 flex items-start gap-2.5">
                <Lock className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
                <div>
                  {hasRecordedHistory === true
                    ? "Nome, gruppo muscolare, attrezzatura, categoria e unità di misura sono bloccati perché l'esercizio ha già dati storici registrati. Puoi modificare liberamente passo di incremento, progressione e note."
                    : 'Verifica dello storico non disponibile: i campi identificativi e metrici restano protetti. Puoi modificare passo di incremento, progressione e note.'}
                </div>
              </div>
            )}

            {formError && (
              <div
                role="alert"
                className="p-3 rounded-2xl bg-red-500/10 border border-red-500/30 text-xs text-red-200 flex items-start gap-2"
              >
                <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                <span>{formError}</span>
              </div>
            )}

            <div>
              <label htmlFor={nameId} className="block text-xs font-semibold text-zinc-300 mb-1">
                Nome Esercizio
              </label>
              <input
                id={nameId}
                type="text"
                required
                maxLength={80}
                disabled={isHistoryLocked}
                placeholder="Es. Hack squat con bilanciere"
                value={name}
                onFocus={e => e.currentTarget.select()}
                onChange={e => {
                  const nextName = e.target.value;
                  setName(nextName);
                  if (formError) setFormError(null);
                  if (!unitManuallyEdited && !isHistoryLocked) {
                    syncInferredUnitAndStep(nextName, equipment, category);
                  }
                }}
                className="w-full bg-zinc-800 border border-zinc-700 rounded-xl px-3 py-2.5 text-sm text-white focus:outline-none focus:border-emerald-500 disabled:opacity-60 disabled:cursor-not-allowed"
              />
              {duplicateNameWarning && (
                <p className="mt-1.5 text-[11px] text-amber-300 flex items-center gap-1">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span>Esiste già una variante con questo nome nel catalogo.</span>
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor={muscleId} className="block text-xs font-semibold text-zinc-300 mb-1">
                  Gruppo Muscolare
                </label>
                <select
                  id={muscleId}
                  disabled={isHistoryLocked}
                  value={muscleGroup}
                  onChange={e => {
                    setMuscleGroup(e.target.value as MuscleGroup);
                    setMuscleManuallyEdited(true);
                  }}
                  className="w-full bg-zinc-800 border border-zinc-700 rounded-xl px-3 py-2.5 text-xs text-white focus:outline-none focus:border-emerald-500 disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  {ORDERED_MUSCLE_GROUPS.map(mg => (
                    <option key={mg} value={mg}>
                      {MUSCLE_GROUPS[mg].icon} {MUSCLE_GROUPS[mg].label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor={equipmentId} className="block text-xs font-semibold text-zinc-300 mb-1">
                  Attrezzatura
                </label>
                <select
                  id={equipmentId}
                  disabled={isHistoryLocked}
                  value={equipment}
                  onChange={e => {
                    const nextEq = e.target.value as EquipmentType;
                    setEquipment(nextEq);
                    setEquipmentManuallyEdited(true);
                    if (!isHistoryLocked) {
                      syncInferredUnitAndStep(name, nextEq, category);
                    }
                  }}
                  className="w-full bg-zinc-800 border border-zinc-700 rounded-xl px-3 py-2.5 text-xs text-white focus:outline-none focus:border-emerald-500 disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  {EQUIPMENT_OPTIONS.map(opt => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor={categoryId} className="block text-xs font-semibold text-zinc-300 mb-1">
                  Categoria
                </label>
                <select
                  id={categoryId}
                  disabled={isHistoryLocked}
                  value={category}
                  onChange={e => {
                    const nextCat = e.target.value as ExerciseCategory;
                    const catDefaults = VARIANT_CATEGORY_DEFAULTS[nextCat];
                    const nextEq = equipmentManuallyEdited ? equipment : catDefaults.equipment;
                    const nextMuscle = muscleManuallyEdited ? muscleGroup : catDefaults.muscle;
                    setCategory(nextCat);
                    if (!equipmentManuallyEdited) {
                      setEquipment(nextEq);
                    }
                    if (!muscleManuallyEdited) {
                      setMuscleGroup(nextMuscle);
                    }
                    if (!isHistoryLocked) {
                      syncInferredUnitAndStep(name, nextEq, nextCat);
                    }
                  }}
                  className="w-full bg-zinc-800 border border-zinc-700 rounded-xl px-3 py-2.5 text-xs text-white focus:outline-none focus:border-emerald-500 disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  {CATEGORY_OPTIONS.map(opt => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor={unitId} className="block text-xs font-semibold text-zinc-300 mb-1">
                  Unità di misura
                </label>
                <select
                  id={unitId}
                  disabled={isHistoryLocked}
                  value={defaultUnit}
                  onChange={e => {
                    const nextUnit = e.target.value as ExerciseVariant['defaultUnit'];
                    setUnitManuallyEdited(true);
                    syncInferredUnitAndStep(name, equipment, category, nextUnit);
                  }}
                  className="w-full bg-zinc-800 border border-zinc-700 rounded-xl px-3 py-2.5 text-xs text-white focus:outline-none focus:border-emerald-500 disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  {UNIT_OPTIONS.map(opt => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-zinc-300 mb-1">
                {getStepLabelForUnit(defaultUnit)}
              </label>
              <EditableNumberInput
                min={stepConstraints.min}
                max={stepConstraints.max}
                allowDecimal={stepConstraints.allowDecimal}
                fallbackValue={stepFallbackValue}
                value={suggestedStep}
                onChange={val => setSuggestedStep(val)}
                ariaLabel="Step incremento"
                className="w-full bg-zinc-800 border border-zinc-700 rounded-xl px-3 py-2.5 text-xs font-mono font-bold text-white focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor={ruleId} className="block text-xs font-semibold text-zinc-300">
                  Regola di progressione
                </label>
                <span className="text-[10px] text-zinc-500">Preset rapidi</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {VARIANT_PROGRESSION_PRESETS.map(preset => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handleApplyPreset(preset.id)}
                    className="px-2.5 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-[11px] font-semibold text-zinc-200 transition-colors"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
              <textarea
                id={ruleId}
                rows={2}
                placeholder="Come progredire con carico, ripetizioni o durata..."
                value={progressionRule}
                onChange={e => {
                  setProgressionRule(e.target.value);
                  setRuleManuallyEdited(true);
                }}
                className="w-full bg-zinc-800 border border-zinc-700 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-500 resize-none"
              />
            </div>

            <div>
              <label htmlFor={notesId} className="block text-xs font-semibold text-zinc-300 mb-1">
                Note di esecuzione (opzionale)
              </label>
              <textarea
                id={notesId}
                rows={2}
                placeholder="Indicazioni tecniche, postura o RPE..."
                value={notes}
                onChange={e => setNotes(e.target.value)}
                className="w-full bg-zinc-800 border border-zinc-700 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-500 resize-none"
              />
            </div>
          </>
        )}

        <div className="flex gap-2 pt-2 border-t border-zinc-800/80">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 min-h-[44px] py-2.5 bg-zinc-800 hover:bg-zinc-700 text-zinc-200 rounded-xl text-xs font-bold transition-colors"
          >
            Annulla
          </button>
          {!isEditBlocked && (
            <button
              type="submit"
              className="flex-1 min-h-[44px] py-2.5 bg-emerald-500 hover:bg-emerald-400 text-zinc-950 rounded-xl text-xs font-black transition-colors"
            >
              {resolvedSubmitLabel}
            </button>
          )}
        </div>
      </form>
    </ModalShell>
  );
};
