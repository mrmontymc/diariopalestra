import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Lock,
  PenLine,
  Plus
} from 'lucide-react';
import type {
  CardioUserProfile,
  ExerciseVariant,
  ExerciseVariantStats,
  LegacyMetconProtocolType,
  MetconMovementItem,
  MetconResultLog
} from '../../types/workout';
import { buildIntervalExecutionPlan } from '../../utils/intervalEngine';
import { isVariantArchived } from '../../utils/exerciseSemantics';
import {
  TABATA_DEFAULT_ROUNDS,
  TABATA_REST_SEC,
  TABATA_WORK_SEC,
  resolveEffectiveEmomMode,
  resolveTabataTimingForRuntime,
  tryComputeEmomTiming
} from '../../utils/metconTiming';
import { METRIC_LIMITS } from '../../utils/numericInputRules';
import type { MetconUiDiagnosticsState } from '../../utils/metconUiOptions';
import type {
  MetconDraftMetadataPatch,
  MetconDraftOrigin
} from '../../utils/metconWorkspaceState';
import { StrictNumericInput } from './StrictNumericInput';
import { ExerciseFormModal, type ExerciseFormPayload } from '../ExerciseFormModal';
import { ExercisePickerModal } from '../ExercisePickerModal';
import { MetconGenerationDiagnosticsBanner } from '../MetconGenerationOptionsPanel';
import { MetconEditorMovementRow } from './MetconEditorMovementRow';
import {
  EDITABLE_PROTOCOL_OPTIONS,
  EMPTY_METCON_MOVEMENTS_MESSAGE,
  buildEmptyProtocolDraft,
  computeDraftForProtocolChange,
  computeUpdatedMovement,
  createMovementFromVariant,
  formatEditorDurationIt,
  getEditorProtocolLabelIt,
  syncDraftEmomTimeCap
} from './metconEditorUtils';

export interface MetconEditorPanelProps {
  draftMetcon: MetconResultLog | null;
  draftOrigin: MetconDraftOrigin;
  hasStructuralManualEdits: boolean;
  diagnostics: MetconUiDiagnosticsState | null;
  proposalRevision: number;
  isProposalStale: boolean;
  variants: ExerciseVariant[];
  variantWeights: Record<string, ExerciseVariantStats>;
  userProfile?: CardioUserProfile;
  prsResetAt?: number | null;
  onAddCustomVariant: (payload: Omit<ExerciseVariant, 'id'>) => ExerciseVariant;
  onUpdateMetadata: (patch: MetconDraftMetadataPatch) => void;
  onUpdateStructure: (nextDraft: MetconResultLog) => void;
  onFieldErrorsChange?: (errors: Record<string, string>) => void;
}

const ORIGIN_LABEL_IT: Record<MetconDraftOrigin, string> = {
  new_empty: 'Nuova bozza',
  existing: 'Esistente',
  generated: 'Da Genera',
  wod_catalog: 'Dal catalogo',
  template: 'Da modello'
};

export const MetconEditorPanel: React.FC<MetconEditorPanelProps> = ({
  draftMetcon,
  draftOrigin,
  hasStructuralManualEdits,
  diagnostics,
  proposalRevision,
  isProposalStale,
  variants,
  variantWeights,
  userProfile,
  prsResetAt,
  onAddCustomVariant,
  onUpdateMetadata,
  onUpdateStructure,
  onFieldErrorsChange
}) => {
  const titleInputId = useId();
  const instructionsInputId = useId();
  const protocolSelectId = useId();
  const emomIntervalId = useId();
  const newDraftTitleId = useId();

  const [newProtocolChoice, setNewProtocolChoice] = useState<LegacyMetconProtocolType>('amrap');
  const [newDraftTitle, setNewDraftTitle] = useState('');
  const [isPickerOpen, setIsPickerOpen] = useState(false);
  const [createFormState, setCreateFormState] = useState<{
    isOpen: boolean;
    prefillName: string;
  }>({ isOpen: false, prefillName: '' });
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [movementListVersion, setMovementListVersion] = useState(0);

  const onFieldErrorsChangeRef = useRef(onFieldErrorsChange);
  onFieldErrorsChangeRef.current = onFieldErrorsChange;

  useEffect(() => {
    onFieldErrorsChangeRef.current?.(fieldErrors);
  }, [fieldErrors]);

  const handleFieldErrorChange = useCallback((fieldKey: string, error: string | null) => {
    setFieldErrors(prev => {
      if (error === null) {
        if (!(fieldKey in prev)) return prev;
        const next = { ...prev };
        delete next[fieldKey];
        return next;
      }
      if (prev[fieldKey] === error) return prev;
      return { ...prev, [fieldKey]: error };
    });
  }, []);

  const clearMovementFieldErrors = useCallback(() => {
    setFieldErrors(prev => {
      const next: Record<string, string> = {};
      let changed = false;
      for (const [k, v] of Object.entries(prev)) {
        if (k.startsWith('mov:')) {
          changed = true;
        } else {
          next[k] = v;
        }
      }
      return changed ? next : prev;
    });
  }, []);

  const isIntervalReadOnly = draftMetcon?.type === 'interval';

  const emomTimingState = useMemo(() => {
    if (!draftMetcon || draftMetcon.type !== 'emom') return null;
    return tryComputeEmomTiming({
      movementsCount: draftMetcon.movements.length,
      targetRounds: draftMetcon.targetRounds ?? 3,
      emomIntervalSec: draftMetcon.emomIntervalSec,
      emomMode: draftMetcon.emomMode
    });
  }, [draftMetcon]);

  const tabataTimingState = useMemo(() => {
    if (!draftMetcon || draftMetcon.type !== 'tabata') return null;
    return resolveTabataTimingForRuntime({
      targetRounds: draftMetcon.targetRounds,
      timeCapSec: draftMetcon.timeCapSec
    });
  }, [draftMetcon]);

  const intervalPlanState = useMemo(() => {
    if (!draftMetcon || draftMetcon.type !== 'interval') return null;
    if (!draftMetcon.intervalSequence) {
      return {
        ok: false as const,
        errors: ['Configurazione a intervalli priva di sequenza valida.']
      };
    }
    return buildIntervalExecutionPlan(draftMetcon.intervalSequence);
  }, [draftMetcon]);

  const existingVariantNames = useMemo(
    () => variants.map(v => v.name),
    [variants]
  );

  // Explicit empty state (`new_empty`) — zero default movements, zero auto-generation
  if (draftMetcon === null) {
    return (
      <div
        data-testid="workspace-editor-empty"
        className="space-y-5"
      >
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-orange-400">
            <PenLine className="w-4 h-4 shrink-0" aria-hidden="true" />
            <h3 className="text-sm font-semibold text-white">
              Crea un nuovo Metcon
            </h3>
          </div>
          <p className="text-xs text-zinc-400 leading-relaxed">
            Scegli il formato per iniziare una bozza vuota e aggiungi poi gli esercizi dal catalogo.
          </p>
        </div>

        <fieldset className="space-y-2">
          <legend className="text-xs font-semibold text-zinc-300 mb-1">
            Formato
          </legend>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {EDITABLE_PROTOCOL_OPTIONS.map(option => {
              const isSelected = newProtocolChoice === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={isSelected}
                  data-testid={`workspace-editor-protocol-option-${option.id}`}
                  onClick={() => setNewProtocolChoice(option.id)}
                  className={`min-h-[44px] px-3 py-2.5 rounded-xl border text-left transition-colors ${
                    isSelected
                      ? 'bg-orange-500/15 border-orange-500 text-orange-100'
                      : 'bg-zinc-900 border-zinc-800 text-zinc-300 hover:border-zinc-700 hover:text-white'
                  }`}
                >
                  <div className="text-xs font-bold">{option.label}</div>
                  <div className="text-[11px] text-zinc-400 leading-snug mt-0.5">
                    {option.shortDesc}
                  </div>
                </button>
              );
            })}
          </div>
        </fieldset>

        <div>
          <label
            htmlFor={newDraftTitleId}
            className="block text-xs font-semibold text-zinc-300 mb-1"
          >
            Titolo (opzionale)
          </label>
          <input
            id={newDraftTitleId}
            type="text"
            value={newDraftTitle}
            onChange={e => setNewDraftTitle(e.target.value)}
            placeholder={`Es. ${EDITABLE_PROTOCOL_OPTIONS.find(p => p.id === newProtocolChoice)?.label ?? 'Metcon'} mattutino`}
            className="w-full min-h-[44px] bg-zinc-900 border border-zinc-700/80 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-orange-500"
          />
        </div>

        <button
          type="button"
          data-testid="workspace-editor-create-draft"
          onClick={() => {
            onUpdateStructure(
              buildEmptyProtocolDraft(newProtocolChoice, newDraftTitle)
            );
          }}
          className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-orange-500 hover:bg-orange-400 text-zinc-950 text-xs font-bold transition-colors flex items-center justify-center gap-2"
        >
          <Plus className="w-4 h-4 stroke-[2.5]" aria-hidden="true" />
          <span>Inizia bozza {getEditorProtocolLabelIt(newProtocolChoice)}</span>
        </button>
      </div>
    );
  }

  const handleProtocolChange = (nextType: LegacyMetconProtocolType) => {
    if (isIntervalReadOnly || nextType === draftMetcon.type) return;
    onUpdateStructure(computeDraftForProtocolChange(draftMetcon, nextType));
  };

  const handleUpdateMovement = (index: number, patch: Partial<MetconMovementItem>) => {
    if (isIntervalReadOnly) return;
    const prevMov = draftMetcon.movements[index];
    if (!prevMov) return;
    const updatedMov = computeUpdatedMovement(prevMov, patch, variants);
    const nextMovements = draftMetcon.movements.map((m, i) =>
      i === index ? updatedMov : m
    );
    const nextDraft: MetconResultLog = {
      ...draftMetcon,
      movements: nextMovements
    };
    onUpdateStructure(
      nextDraft.type === 'emom' ? syncDraftEmomTimeCap(nextDraft) : nextDraft
    );
  };

  const handleMoveMovement = (fromIndex: number, toIndex: number) => {
    if (isIntervalReadOnly) return;
    if (
      toIndex < 0 ||
      toIndex >= draftMetcon.movements.length ||
      fromIndex === toIndex
    ) {
      return;
    }
    const nextMovements = [...draftMetcon.movements];
    const [moved] = nextMovements.splice(fromIndex, 1);
    nextMovements.splice(toIndex, 0, moved);
    const nextDraft: MetconResultLog = {
      ...draftMetcon,
      movements: nextMovements
    };
    clearMovementFieldErrors();
    setMovementListVersion(v => v + 1);
    onUpdateStructure(
      nextDraft.type === 'emom' ? syncDraftEmomTimeCap(nextDraft) : nextDraft
    );
  };

  const handleRemoveMovement = (index: number) => {
    if (isIntervalReadOnly) return;
    if (index < 0 || index >= draftMetcon.movements.length) return;
    const nextMovements = draftMetcon.movements.filter((_, i) => i !== index);
    const nextDraft: MetconResultLog = {
      ...draftMetcon,
      movements: nextMovements
    };
    clearMovementFieldErrors();
    setMovementListVersion(v => v + 1);
    onUpdateStructure(
      nextDraft.type === 'emom' ? syncDraftEmomTimeCap(nextDraft) : nextDraft
    );
  };

  const appendMovementFromVariant = (
    variant: ExerciseVariant,
    allVariants: readonly ExerciseVariant[]
  ) => {
    if (isIntervalReadOnly || isVariantArchived(variant)) return;
    const newMov = createMovementFromVariant(variant, allVariants);
    const nextDraft: MetconResultLog = {
      ...draftMetcon,
      movements: [...draftMetcon.movements, newMov]
    };
    onUpdateStructure(
      nextDraft.type === 'emom' ? syncDraftEmomTimeCap(nextDraft) : nextDraft
    );
  };

  const handlePickVariant = (variantId: string) => {
    const picked = variants.find(v => v.id === variantId && !isVariantArchived(v));
    if (!picked) return;
    appendMovementFromVariant(picked, variants);
    setIsPickerOpen(false);
  };

  const handleCreateCustomVariant = (payload: ExerciseFormPayload) => {
    const created = onAddCustomVariant(payload);
    appendMovementFromVariant(created, [...variants, created]);
    setCreateFormState({ isOpen: false, prefillName: '' });
    setIsPickerOpen(false);
  };

  const timeCapMinValue =
    typeof draftMetcon.timeCapSec === 'number' &&
    Number.isFinite(draftMetcon.timeCapSec) &&
    draftMetcon.timeCapSec > 0
      ? Math.max(1, Math.round(draftMetcon.timeCapSec / 60))
      : 0;

  const hasForTimeCap =
    draftMetcon.type === 'for_time' &&
    typeof draftMetcon.timeCapSec === 'number' &&
    Number.isFinite(draftMetcon.timeCapSec) &&
    draftMetcon.timeCapSec > 0;

  const effectiveEmomMode =
    draftMetcon.type === 'emom'
      ? resolveEffectiveEmomMode(draftMetcon.emomMode)
      : 'alternating_station';

  const tabataRoundsValue =
    draftMetcon.type === 'tabata' &&
    typeof draftMetcon.targetRounds === 'number' &&
    Number.isFinite(draftMetcon.targetRounds) &&
    draftMetcon.targetRounds >= 1
      ? draftMetcon.targetRounds
      : draftMetcon.type === 'tabata' && tabataTimingState?.ok
        ? tabataTimingState.value.totalRounds
        : TABATA_DEFAULT_ROUNDS;

  return (
    <>
      <div data-testid="workspace-editor-panel" className="space-y-4">
        {/* Status badges */}
        <div className="flex items-center flex-wrap gap-1.5">
          <span className="px-2 py-1 rounded-lg bg-zinc-900 border border-zinc-800 text-[10px] font-semibold text-zinc-300">
            {ORIGIN_LABEL_IT[draftOrigin]}
          </span>
          <span className="px-2 py-1 rounded-lg bg-zinc-900 border border-zinc-800 text-[10px] font-semibold text-orange-300">
            {getEditorProtocolLabelIt(draftMetcon.type)}
          </span>
          {hasStructuralManualEdits && (
            <span
              data-testid="workspace-editor-manual-badge"
              className="px-2 py-1 rounded-lg bg-amber-500/15 border border-amber-500/35 text-[10px] font-semibold text-amber-300"
            >
              Modificato manualmente
            </span>
          )}
          {isIntervalReadOnly && (
            <span
              data-testid="workspace-editor-readonly-badge"
              className="px-2 py-1 rounded-lg bg-cyan-500/15 border border-cyan-500/35 text-[10px] font-semibold text-cyan-200 flex items-center gap-1"
            >
              <Lock className="w-3 h-3 shrink-0" aria-hidden="true" />
              <span>Sola lettura · Intervalli</span>
            </span>
          )}
        </div>

        {/* Preserved diagnostics banner (cleared automatically on D1 structural edits) */}
        {diagnostics && (
          <MetconGenerationDiagnosticsBanner
            diagnostics={diagnostics}
            hasStaleGenerationOptions={isProposalStale}
            proposalRevision={proposalRevision}
            testIdPrefix="workspace-editor"
          />
        )}

        {/* Metadata section — always dispatches UPDATE_DRAFT_METADATA (never invalidates D1) */}
        <section className="space-y-3 p-3.5 rounded-2xl bg-zinc-900/60 border border-zinc-800">
          <div>
            <label
              htmlFor={titleInputId}
              className="block text-xs font-semibold text-zinc-300 mb-1"
            >
              Titolo Metcon
            </label>
            <input
              id={titleInputId}
              type="text"
              value={draftMetcon.title}
              data-testid="workspace-editor-title"
              onChange={e => onUpdateMetadata({ title: e.target.value })}
              placeholder="Es. AMRAP 12 min, Hero WOD, Circuito..."
              className="w-full min-h-[44px] bg-zinc-950 border border-zinc-700/80 rounded-xl px-3 py-2 text-xs font-semibold text-white focus:outline-none focus:border-orange-500"
            />
          </div>

          <div>
            <label
              htmlFor={instructionsInputId}
              className="block text-xs font-semibold text-zinc-300 mb-1"
            >
              Istruzioni e note
            </label>
            <textarea
              id={instructionsInputId}
              rows={2}
              value={draftMetcon.instructions ?? ''}
              data-testid="workspace-editor-instructions"
              onChange={e => onUpdateMetadata({ instructions: e.target.value })}
              placeholder="Indicazioni su standard, recuperi o versioni scalate..."
              className="w-full bg-zinc-950 border border-zinc-700/80 rounded-xl px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-orange-500 resize-none"
            />
          </div>
        </section>

        {/* Protocol parameters section */}
        <section className="space-y-3 p-3.5 rounded-2xl bg-zinc-900/60 border border-zinc-800">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-300">
              Parametri protocollo
            </h3>
          </div>

          {isIntervalReadOnly ? (
            <div className="space-y-2.5">
              <div
                role="note"
                data-testid="workspace-editor-interval-readonly-notice"
                className="p-3 rounded-xl bg-cyan-950/35 border border-cyan-500/35 text-xs text-cyan-100 leading-relaxed flex items-start gap-2"
              >
                <Lock className="w-4 h-4 text-cyan-300 shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  La sequenza a intervalli è protetta in sola lettura in questa vista. Puoi modificare titolo e istruzioni senza alterare stazioni o tempi.
                </span>
              </div>

              {intervalPlanState?.ok ? (
                <div
                  data-testid="workspace-editor-interval-summary"
                  className="text-xs font-mono text-zinc-200 tabular-nums space-y-1"
                >
                  <p>
                    {draftMetcon.intervalSequence?.stations.length ?? 0} stazioni ·{' '}
                    {intervalPlanState.value.stationSlots.length} slot pianificati ·{' '}
                    {intervalPlanState.value.durationSummary.durationEvaluability === 'evaluable' &&
                    typeof intervalPlanState.value.durationSummary.prescribedDurationSec === 'number'
                      ? `Durata prescritta: ${formatEditorDurationIt(intervalPlanState.value.durationSummary.prescribedDurationSec)}`
                      : 'Durata prescritta non determinabile'}
                  </p>
                  {typeof draftMetcon.timeCapSec === 'number' &&
                    Number.isFinite(draftMetcon.timeCapSec) &&
                    draftMetcon.timeCapSec > 0 && (
                      <p className="text-zinc-400">
                        Limite massimo (time cap): {formatEditorDurationIt(draftMetcon.timeCapSec)}
                      </p>
                    )}
                </div>
              ) : (
                <div
                  role="alert"
                  data-testid="workspace-editor-interval-invalid"
                  className="p-2.5 rounded-xl bg-red-500/10 border border-red-500/35 text-xs text-red-200 flex items-start gap-2"
                >
                  <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    {intervalPlanState?.errors[0] || 'Sequenza a intervalli non valida.'}
                  </span>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              <div>
                <label
                  htmlFor={protocolSelectId}
                  className="block text-xs font-semibold text-zinc-300 mb-1"
                >
                  Formato
                </label>
                <select
                  id={protocolSelectId}
                  value={draftMetcon.type}
                  data-testid="workspace-editor-protocol-select"
                  onChange={e =>
                    handleProtocolChange(e.target.value as LegacyMetconProtocolType)
                  }
                  className="w-full min-h-[44px] bg-zinc-950 border border-zinc-700/80 rounded-xl px-3 py-2 text-xs font-semibold text-white focus:outline-none focus:border-orange-500"
                >
                  {EDITABLE_PROTOCOL_OPTIONS.map(option => (
                    <option key={option.id} value={option.id}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </div>

              {(draftMetcon.type === 'amrap' || draftMetcon.type === 'rounds_cap') && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-start">
                  <div>
                    <label className="block text-xs font-semibold text-zinc-300 mb-1">
                      {draftMetcon.type === 'amrap'
                        ? 'Durata (min)'
                        : 'Finestra massima (min)'}
                    </label>
                    <StrictNumericInput
                      key={`${draftMetcon.type}-timecap`}
                      min={1}
                      max={METRIC_LIMITS.METCON_TIME_CAP_MIN_MAX}
                      allowEmpty={false}
                      fieldLabel={
                        draftMetcon.type === 'amrap'
                          ? 'Durata'
                          : 'Finestra massima'
                      }
                      unitLabel="min"
                      hintText={`Intervallo: 1–${METRIC_LIMITS.METCON_TIME_CAP_MIN_MAX} min`}
                      value={timeCapMinValue || (draftMetcon.type === 'amrap' ? 8 : 10)}
                      onValidChange={val => {
                        if (val === undefined || val <= 0) return;
                        onUpdateStructure({
                          ...draftMetcon,
                          timeCapSec: val * 60
                        });
                      }}
                      onErrorChange={err => handleFieldErrorChange('timeCapMin', err)}
                      ariaLabel="Durata in minuti"
                      testId="workspace-editor-duration-min"
                      errorTestId="workspace-editor-duration-error"
                      className="w-full min-h-[44px] bg-zinc-950 border border-zinc-700/80 rounded-xl px-3 py-2 text-xs font-mono font-bold text-white text-center tabular-nums focus:outline-none focus:border-orange-500"
                    />
                  </div>

                  {draftMetcon.type === 'rounds_cap' && (
                    <div>
                      <label className="block text-xs font-semibold text-zinc-300 mb-1">
                        Giri di riferimento (opz.)
                      </label>
                      <StrictNumericInput
                        key="rounds_cap-rounds"
                        min={0}
                        max={METRIC_LIMITS.METCON_ROUNDS_MAX}
                        allowEmpty={true}
                        fieldLabel="Giri di riferimento"
                        placeholder="Nessuno"
                        hintText={`0–${METRIC_LIMITS.METCON_ROUNDS_MAX} (0 o vuoto = nessuno)`}
                        value={draftMetcon.targetRounds}
                        onValidChange={val =>
                          onUpdateStructure({
                            ...draftMetcon,
                            targetRounds: val !== undefined && val > 0 ? val : undefined
                          })
                        }
                        onErrorChange={err => handleFieldErrorChange('targetRounds', err)}
                        ariaLabel="Giri di riferimento Rounds Cap"
                        testId="workspace-editor-roundscap-rounds"
                        errorTestId="workspace-editor-roundscap-rounds-error"
                        className="w-full min-h-[44px] bg-zinc-950 border border-zinc-700/80 rounded-xl px-3 py-2 text-xs font-mono font-bold text-white text-center tabular-nums focus:outline-none focus:border-orange-500"
                      />
                    </div>
                  )}
                </div>
              )}

              {draftMetcon.type === 'for_time' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-start">
                  <div>
                    <label className="block text-xs font-semibold text-zinc-300 mb-1">
                      Giri target
                    </label>
                    <StrictNumericInput
                      key="for_time-rounds"
                      min={0}
                      max={METRIC_LIMITS.METCON_ROUNDS_MAX}
                      allowEmpty={true}
                      fieldLabel="Giri target"
                      placeholder="Nessuno"
                      hintText={`0–${METRIC_LIMITS.METCON_ROUNDS_MAX} (0 o vuoto = nessuno)`}
                      value={draftMetcon.targetRounds}
                      onValidChange={val =>
                        onUpdateStructure({
                          ...draftMetcon,
                          targetRounds: val !== undefined && val > 0 ? val : undefined
                        })
                      }
                      onErrorChange={err => handleFieldErrorChange('targetRounds', err)}
                      ariaLabel="Giri target For Time"
                      testId="workspace-editor-fortime-rounds"
                      errorTestId="workspace-editor-fortime-rounds-error"
                      className="w-full min-h-[44px] bg-zinc-950 border border-zinc-700/80 rounded-xl px-3 py-2 text-xs font-mono font-bold text-white text-center tabular-nums focus:outline-none focus:border-orange-500"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs font-semibold text-zinc-300">
                        Limite di tempo
                      </label>
                      <label className="flex items-center gap-1.5 text-[11px] text-zinc-300 cursor-pointer min-h-[24px]">
                        <input
                          type="checkbox"
                          checked={hasForTimeCap}
                          aria-label="Attiva limite di tempo For Time"
                          data-testid="workspace-editor-fortime-cap-toggle"
                          onChange={e =>
                            onUpdateStructure({
                              ...draftMetcon,
                              timeCapSec: e.target.checked
                                ? (timeCapMinValue > 0 ? timeCapMinValue : 15) * 60
                                : undefined
                            })
                          }
                          className="rounded border-zinc-600 bg-zinc-950 text-orange-500"
                        />
                        <span>Attivo</span>
                      </label>
                    </div>
                    {hasForTimeCap ? (
                      <StrictNumericInput
                        key="for_time-timecap"
                        min={1}
                        max={METRIC_LIMITS.METCON_TIME_CAP_MIN_MAX}
                        allowEmpty={false}
                        fieldLabel="Limite di tempo"
                        unitLabel="min"
                        hintText={`Intervallo: 1–${METRIC_LIMITS.METCON_TIME_CAP_MIN_MAX} min`}
                        value={timeCapMinValue || 15}
                        onValidChange={val => {
                          if (val === undefined || val <= 0) return;
                          onUpdateStructure({
                            ...draftMetcon,
                            timeCapSec: val * 60
                          });
                        }}
                        onErrorChange={err => handleFieldErrorChange('timeCapMin', err)}
                        ariaLabel="Limite di tempo For Time in minuti"
                        testId="workspace-editor-fortime-timecap"
                        errorTestId="workspace-editor-fortime-timecap-error"
                        className="w-full min-h-[44px] bg-zinc-950 border border-zinc-700/80 rounded-xl px-3 py-2 text-xs font-mono font-bold text-white text-center tabular-nums focus:outline-none focus:border-orange-500"
                      />
                    ) : (
                      <div className="min-h-[44px] flex items-center justify-center rounded-xl bg-zinc-950/60 border border-zinc-800 text-[11px] text-zinc-400 italic">
                        Senza limite di tempo
                      </div>
                    )}
                  </div>
                </div>
              )}

              {draftMetcon.type === 'emom' && (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor={emomIntervalId}
                        className="block text-xs font-semibold text-zinc-300 mb-1"
                      >
                        Frazione intervallo
                      </label>
                      <select
                        id={emomIntervalId}
                        value={draftMetcon.emomIntervalSec ?? 60}
                        aria-label="Frazione intervallo EMOM"
                        onChange={e =>
                          onUpdateStructure(
                            syncDraftEmomTimeCap({
                              ...draftMetcon,
                              emomIntervalSec: Number(e.target.value)
                            })
                          )
                        }
                        className="w-full min-h-[44px] bg-zinc-950 border border-zinc-700/80 rounded-xl px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-orange-500"
                      >
                        <option value={30}>30 secondi</option>
                        <option value={45}>45 secondi</option>
                        <option value={60}>60 secondi (1 min)</option>
                        <option value={90}>90 secondi (1 min 30 s)</option>
                        <option value={120}>120 secondi (2 min)</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-zinc-300 mb-1">
                        {effectiveEmomMode === 'alternating_station'
                          ? 'Rotazioni complete'
                          : 'Numero di intervalli'}
                      </label>
                      <StrictNumericInput
                        key="emom-rounds"
                        min={1}
                        max={METRIC_LIMITS.METCON_ROUNDS_MAX}
                        allowEmpty={false}
                        fieldLabel={
                          effectiveEmomMode === 'alternating_station'
                            ? 'Rotazioni complete'
                            : 'Numero di intervalli'
                        }
                        hintText={`Intervallo: 1–${METRIC_LIMITS.METCON_ROUNDS_MAX}`}
                        value={draftMetcon.targetRounds ?? 3}
                        onValidChange={val => {
                          if (val === undefined || val < 1) return;
                          onUpdateStructure(
                            syncDraftEmomTimeCap({
                              ...draftMetcon,
                              targetRounds: val
                            })
                          );
                        }}
                        onErrorChange={err => handleFieldErrorChange('targetRounds', err)}
                        ariaLabel={
                          effectiveEmomMode === 'alternating_station'
                            ? 'Rotazioni complete EMOM'
                            : 'Numero di intervalli EMOM'
                        }
                        testId="workspace-editor-emom-rounds"
                        errorTestId="workspace-editor-emom-rounds-error"
                        className="w-full min-h-[44px] bg-zinc-950 border border-zinc-700/80 rounded-xl px-3 py-2 text-xs font-mono font-bold text-white text-center tabular-nums focus:outline-none focus:border-orange-500"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      aria-pressed={effectiveEmomMode === 'alternating_station'}
                      onClick={() =>
                        onUpdateStructure(
                          syncDraftEmomTimeCap({
                            ...draftMetcon,
                            emomMode: 'alternating_station'
                          })
                        )
                      }
                      className={`min-h-[44px] px-3 py-2 rounded-xl border text-left transition-colors ${
                        effectiveEmomMode === 'alternating_station'
                          ? 'bg-orange-500/15 border-orange-500 text-orange-100'
                          : 'bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-white'
                      }`}
                    >
                      <div className="text-xs font-bold">A rotazione</div>
                      <div className="text-[10px] opacity-80 leading-tight mt-0.5">
                        1 movimento per intervallo
                      </div>
                    </button>
                    <button
                      type="button"
                      aria-pressed={effectiveEmomMode === 'all_movements'}
                      onClick={() =>
                        onUpdateStructure(
                          syncDraftEmomTimeCap({
                            ...draftMetcon,
                            emomMode: 'all_movements'
                          })
                        )
                      }
                      className={`min-h-[44px] px-3 py-2 rounded-xl border text-left transition-colors ${
                        effectiveEmomMode === 'all_movements'
                          ? 'bg-orange-500/15 border-orange-500 text-orange-100'
                          : 'bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-white'
                      }`}
                    >
                      <div className="text-xs font-bold">Tutti i movimenti</div>
                      <div className="text-[10px] opacity-80 leading-tight mt-0.5">
                        Sequenza completa per intervallo
                      </div>
                    </button>
                  </div>

                  {fieldErrors.targetRounds ? (
                    <div
                      role="alert"
                      data-testid="workspace-editor-emom-error"
                      className="p-2.5 rounded-xl bg-red-500/10 border border-red-500/35 text-[11px] text-red-200 flex items-start gap-2"
                    >
                      <AlertTriangle className="w-3.5 h-3.5 text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
                      <span>
                        Riepilogo non disponibile finché il valore di rotazioni/intervalli non viene corretto.
                      </span>
                    </div>
                  ) : emomTimingState?.ok ? (
                    <p
                      data-testid="workspace-editor-emom-summary"
                      className="text-[11px] font-mono text-orange-300 tabular-nums"
                    >
                      {emomTimingState.value.totalIntervals} intervalli ·{' '}
                      {formatEditorDurationIt(emomTimingState.value.totalDurationSec)} totali
                    </p>
                  ) : (
                    <div
                      role="alert"
                      data-testid="workspace-editor-emom-error"
                      className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/35 text-[11px] text-amber-200 flex items-start gap-2"
                    >
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
                      <span>{emomTimingState?.error}</span>
                    </div>
                  )}
                </div>
              )}

              {draftMetcon.type === 'tabata' && (
                <div className="space-y-2.5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-start">
                    <div>
                      <label className="block text-xs font-semibold text-zinc-300 mb-1">
                        Round Tabata
                      </label>
                      <StrictNumericInput
                        key="tabata-rounds"
                        min={1}
                        max={METRIC_LIMITS.METCON_ROUNDS_MAX}
                        allowEmpty={false}
                        fieldLabel="Round Tabata"
                        hintText={`Intervallo: 1–${METRIC_LIMITS.METCON_ROUNDS_MAX}`}
                        value={tabataRoundsValue}
                        onValidChange={val => {
                          if (val === undefined || val < 1) return;
                          const computed = resolveTabataTimingForRuntime({ targetRounds: val });
                          onUpdateStructure({
                            ...draftMetcon,
                            targetRounds: val,
                            timeCapSec: computed.ok ? computed.value.totalDurationSec : undefined
                          });
                        }}
                        onErrorChange={err => handleFieldErrorChange('tabataRounds', err)}
                        ariaLabel="Round Tabata"
                        testId="workspace-editor-tabata-rounds"
                        errorTestId="workspace-editor-tabata-rounds-error"
                        className="w-full min-h-[44px] bg-zinc-950 border border-zinc-700/80 rounded-xl px-3 py-2 text-xs font-mono font-bold text-white text-center tabular-nums focus:outline-none focus:border-orange-500"
                      />
                    </div>
                    <div className="min-h-[44px] sm:mt-5 px-3 py-2 rounded-xl bg-zinc-950/60 border border-zinc-800 flex items-center justify-between text-[11px] font-mono text-zinc-300 tabular-nums">
                      <span>Ciclo fisso</span>
                      <span>
                        {TABATA_WORK_SEC} s / {TABATA_REST_SEC} s
                      </span>
                    </div>
                  </div>
                  {fieldErrors.tabataRounds ? (
                    <div
                      role="alert"
                      data-testid="workspace-editor-tabata-error"
                      className="p-2.5 rounded-xl bg-red-500/10 border border-red-500/35 text-[11px] text-red-200"
                    >
                      Riepilogo non disponibile finché il numero di round Tabata non viene corretto.
                    </div>
                  ) : tabataTimingState?.ok ? (
                    <p
                      data-testid="workspace-editor-tabata-summary"
                      className="text-[11px] font-mono text-orange-300 tabular-nums"
                    >
                      Durata totale: {formatEditorDurationIt(tabataTimingState.value.totalDurationSec)}
                    </p>
                  ) : (
                    <div
                      role="alert"
                      data-testid="workspace-editor-tabata-error"
                      className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/35 text-[11px] text-amber-200"
                    >
                      {tabataTimingState?.error}
                    </div>
                  )}
                </div>
              )}

              {draftMetcon.type === 'free' && (
                <p className="text-xs text-zinc-400 italic">
                  Nessun limite di tempo o target fisso.
                </p>
              )}
            </div>
          )}
        </section>

        {/* Movements section */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-300 tabular-nums">
              {isIntervalReadOnly
                ? `Stazioni (${draftMetcon.intervalSequence?.stations.length ?? 0})`
                : `Movimenti (${draftMetcon.movements.length})`}
            </h3>
            {!isIntervalReadOnly && (
              <button
                type="button"
                data-testid="workspace-editor-add-movement"
                onClick={() => setIsPickerOpen(true)}
                className="min-h-[44px] px-3.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs font-semibold text-orange-300 flex items-center gap-1.5 transition-colors"
              >
                <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Aggiungi esercizio</span>
              </button>
            )}
          </div>

          {isIntervalReadOnly ? (
            <div className="space-y-2" data-testid="workspace-editor-interval-stations">
              {draftMetcon.intervalSequence?.stations.map((station, stIdx) => (
                <div
                  key={station.id || stIdx}
                  className="p-3 rounded-2xl bg-zinc-900 border border-zinc-800 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-white">
                      {station.label || `Stazione ${stIdx + 1}`}
                    </span>
                    <span className="text-[11px] font-mono text-zinc-400 tabular-nums">
                      {station.completionTrigger === 'duration'
                        ? `${station.workSec} s lavoro`
                        : 'A prescrizione'}
                      {typeof station.restAfterSec === 'number' && station.restAfterSec > 0
                        ? ` · ${station.restAfterSec} s recupero`
                        : ''}
                    </span>
                  </div>
                  <ul className="space-y-1 pl-3 border-l border-zinc-700">
                    {station.movements.map((mov, mIdx) => (
                      <li key={mIdx} className="text-xs text-zinc-300">
                        <span className="font-medium text-white">{mov.name}</span>
                        {mov.repsOrDist ? (
                          <span className="text-zinc-400"> · {mov.repsOrDist}</span>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          ) : draftMetcon.movements.length === 0 ? (
            <div
              data-testid="workspace-editor-no-movements"
              className="p-5 rounded-2xl bg-zinc-900/50 border border-dashed border-zinc-700 text-center space-y-3"
            >
              <p className="text-xs font-medium text-amber-200">
                {EMPTY_METCON_MOVEMENTS_MESSAGE}
              </p>
              <button
                type="button"
                onClick={() => setIsPickerOpen(true)}
                className="min-h-[44px] px-4 rounded-xl bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-xs font-semibold text-white inline-flex items-center gap-1.5 transition-colors"
              >
                <Plus className="w-4 h-4 text-orange-400" aria-hidden="true" />
                <span>Aggiungi il primo esercizio</span>
              </button>
            </div>
          ) : (
            <div className="space-y-2.5">
              {draftMetcon.movements.map((mov, idx) => (
                <MetconEditorMovementRow
                  key={`${movementListVersion}-${mov.variantId ?? 'custom'}-${idx}`}
                  movement={mov}
                  index={idx}
                  totalCount={draftMetcon.movements.length}
                  variants={variants}
                  onUpdate={handleUpdateMovement}
                  onFieldErrorChange={handleFieldErrorChange}
                  onMoveUp={i => handleMoveMovement(i, i - 1)}
                  onMoveDown={i => handleMoveMovement(i, i + 1)}
                  onRemove={handleRemoveMovement}
                />
              ))}
            </div>
          )}
        </section>
      </div>

      <ExercisePickerModal
        isOpen={isPickerOpen}
        onClose={() => setIsPickerOpen(false)}
        onSelect={handlePickVariant}
        mode="pick"
        variants={variants}
        variantWeights={variantWeights}
        userProfile={userProfile}
        prsResetAt={prsResetAt}
        title="Aggiungi esercizio al Metcon"
        subtitle="Seleziona dal catalogo"
        showQuickPicks={false}
        createButtonLabel="Crea nuovo esercizio"
        onRequestCreateCustom={prefillName => {
          setCreateFormState({ isOpen: true, prefillName });
        }}
      />

      <ExerciseFormModal
        isOpen={createFormState.isOpen}
        mode="create"
        prefillName={createFormState.prefillName}
        defaultCategory="funzionale"
        existingNames={existingVariantNames}
        title="Nuovo Esercizio Personalizzato"
        subtitle="Aggiungi al catalogo e al Metcon"
        submitLabel="Crea e aggiungi"
        onClose={() => setCreateFormState({ isOpen: false, prefillName: '' })}
        onSubmit={handleCreateCustomVariant}
      />
    </>
  );
};
